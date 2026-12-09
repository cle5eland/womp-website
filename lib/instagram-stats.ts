import "server-only";

import { unstable_cache } from "next/cache";

// Reuse the generic retry helper that lives in the SoundCloud namespace —
// it isn't actually SoundCloud-specific, just where it first landed.
import { fetchWithRetry } from "@/lib/soundcloud-http";
import { isDatabaseConfigured } from "@/lib/db";
import { readBotSettings } from "@/lib/ig-bot/settings";
import { readActiveToken } from "@/lib/ig-bot/token-store";
import type { InstagramStats } from "@/lib/instagram-types";
import { readStatsSnapshot } from "@/lib/instagram-store";

/**
 * Instagram Graph API (Instagram Login flow).
 *
 * Authoritative reference:
 *   - https://developers.facebook.com/docs/instagram-platform/instagram-graph-api
 *   - https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/business-login
 *
 * Unlike Spotify and SoundCloud, which allow app-level access to public data,
 * Instagram needs a user-authorized token, and the account must be a Business
 * or Creator account.
 *
 * Token: the Instagram keyword bot's active token for @wompbass, from the
 * "womp" Meta app (`lib/ig-bot/token-store.ts`), and its login setup decides
 * the host:
 *   - Instagram Login: graph.instagram.com `/me` (`instagram_business_basic`).
 *   - Unified login: graph.facebook.com `/{account-id}` (`instagram_basic`).
 *     `/me` there is the system user, and `user_id`/`account_type` aren't
 *     fields, so the account ID comes back as `id` and the type is unknown.
 * The bot's daily cron keeps the token healthy and alerts if that fails. This
 * module only reads it. It goes in the `Authorization: Bearer` header, never
 * the URL.
 *
 * Failure behavior: when the live call fails we fall back to the last good
 * snapshot (written daily by the health cron) and mark it `isStale`, so a
 * token problem shows slightly outdated follower counts instead of an empty
 * panel. Only when there's no usable snapshot either do we return `null` and
 * let the UI render its explicit unavailable state.
 */

const COMMON_FIELDS = [
  "username",
  "name",
  "biography",
  "profile_picture_url",
  "followers_count",
  "follows_count",
  "media_count",
];

const INSTAGRAM_LOGIN_FIELDS = ["user_id", "account_type", ...COMMON_FIELDS].join(",");
const UNIFIED_LOGIN_FIELDS = ["id", ...COMMON_FIELDS].join(",");

type RawInstagramProfile = {
  id?: string | number;
  user_id?: string | number;
  username?: string;
  name?: string;
  account_type?: string;
  biography?: string;
  profile_picture_url?: string;
  followers_count?: number;
  follows_count?: number;
  media_count?: number;
};

type GraphErrorBody = {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
  };
};

function asNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function formatFetchedAtLabel(date: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(date);
}

/**
 * The bot's active token and the profile URL to read with it, or `null` when
 * this deployment has no database or bot settings (local dev, usually) or no
 * token has been minted. Never throws.
 */
async function readToken(): Promise<{
  token: string;
  url: URL;
} | null> {
  if (!isDatabaseConfigured()) return null;
  const result = readBotSettings();
  if (!result.ok) return null;
  const { graphVersion, accountId, login } = result.settings;
  try {
    const stored = await readActiveToken(result.settings);
    if (!stored) return null;
    const url =
      login === "unified"
        ? new URL(`https://graph.facebook.com/${graphVersion}/${accountId}`)
        : new URL(`https://graph.instagram.com/${graphVersion}/me`);
    url.searchParams.set(
      "fields",
      login === "unified" ? UNIFIED_LOGIN_FIELDS : INSTAGRAM_LOGIN_FIELDS,
    );
    return { token: stored.accessToken, url };
  } catch (err) {
    // The token store's messages never contain the token.
    console.warn("[instagram] could not read the bot token:", (err as Error).message);
    return null;
  }
}

async function fetchInstagramInner(
  revalidateSeconds: number,
): Promise<InstagramStats | null> {
  const stored = await readToken();
  if (!stored) return null;
  const { url } = stored;

  let res: Response;
  try {
    res = await fetchWithRetry(
      url.toString(),
      {
        headers: {
          accept: "application/json",
          authorization: `Bearer ${stored.token}`,
        },
        next: { revalidate: revalidateSeconds },
      },
      { maxRetries: 3, baseDelayMs: 500 },
    );
  } catch (err) {
    console.warn("[instagram] network error:", (err as Error).message);
    return null;
  }

  if (!res.ok) {
    // Graph API returns a structured error body for 4xx. Surface enough
    // detail in the server log to debug expired/invalid tokens without
    // leaking the token itself.
    let detail = "";
    try {
      const body = (await res.json()) as GraphErrorBody;
      detail = body.error?.message ?? "";
    } catch {
      // ignore parse errors
    }
    console.warn(
      `[instagram] profile fetch failed: HTTP ${res.status}${detail ? ` — ${detail}` : ""}`,
    );
    return null;
  }

  let data: RawInstagramProfile;
  try {
    data = (await res.json()) as RawInstagramProfile;
  } catch (err) {
    console.warn("[instagram] profile JSON parse failed:", (err as Error).message);
    return null;
  }

  const username = asString(data.username);
  if (!username) {
    // No username means we can't even build a profile URL — bail out cleanly.
    console.warn("[instagram] profile returned no username");
    return null;
  }

  const now = new Date();
  const rawId = data.user_id ?? data.id;
  return {
    userId: typeof rawId === "number" ? String(rawId) : (asString(rawId) ?? ""),
    username,
    name: asString(data.name),
    accountType: asString(data.account_type),
    biography: asString(data.biography),
    profilePictureUrl: asString(data.profile_picture_url),
    profileUrl: `https://www.instagram.com/${username}/`,
    followersCount: asNumber(data.followers_count),
    followsCount: asNumber(data.follows_count),
    mediaCount: asNumber(data.media_count),
    fetchedAt: now.toISOString(),
    fetchedAtLabel: formatFetchedAtLabel(now),
  };
}

/**
 * Cached aggregate fetch — mirrors `getSpotifyArtistData` and the SoundCloud
 * caching pattern. Revalidates hourly and is tagged so callers can invalidate
 * via `revalidateTag("instagram")` from a webhook if desired.
 */
const cachedFetchInstagramStats = unstable_cache(
  async () => fetchInstagramInner(60 * 60),
  ["instagram-stats"],
  { revalidate: 3600, tags: ["instagram"] },
);

export async function fetchInstagramStats(): Promise<InstagramStats | null> {
  return cachedFetchInstagramStats();
}

/**
 * Uncached live fetch, for the health cron — it needs to know whether the API
 * works *right now*, which a cached `null` from an hour ago can't tell it.
 */
export async function fetchInstagramStatsLive(): Promise<InstagramStats | null> {
  return fetchInstagramInner(0);
}

/**
 * Snapshot reads are cached alongside the live fetch so a persistently broken
 * token doesn't mean an Edge Config read on every single render.
 */
const cachedReadStatsSnapshot = unstable_cache(
  async () => readStatsSnapshot(),
  ["instagram-stats-snapshot"],
  { revalidate: 3600, tags: ["instagram"] },
);

/**
 * Safe wrapper that never throws. Mirrors `getSpotifyArtistDataSafe` and
 * `getSoundcloudStatsSafe` for symmetry at the call site (`app/page.tsx`),
 * with one addition: if the live call yields nothing, serve the last good
 * snapshot (flagged `isStale`) rather than showing visitors an empty panel.
 */
export async function getInstagramStatsSafe(): Promise<InstagramStats | null> {
  let live: InstagramStats | null = null;
  try {
    live = await fetchInstagramStats();
  } catch (err) {
    console.warn(
      "[instagram] fetchInstagramStats failed:",
      (err as Error).message,
    );
  }
  if (live) return live;

  const snapshot = await cachedReadStatsSnapshot();
  if (snapshot) {
    console.warn(
      `[instagram] serving stale snapshot from ${snapshot.fetchedAt} — live fetch unavailable`,
    );
  }
  return snapshot;
}
