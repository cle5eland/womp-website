import "server-only";

import { get as getGlobalConfigValue } from "@vercel/global-config";

import type { InstagramStats } from "@/lib/instagram-types";

/**
 * The last good Instagram stats snapshot, kept in Vercel Global Config (the
 * current name for what used to be branded "Edge Config").
 *
 * The daily health cron (`app/api/cron/instagram-health`) writes it, and
 * `lib/instagram-stats.ts` serves it when the live call fails, so a token
 * problem shows slightly stale follower counts instead of an empty panel.
 * (The access token itself is the Instagram keyword bot's, kept in the
 * database: see `lib/ig-bot/token-store.ts`.)
 *
 * Reads go through `@vercel/global-config`'s default client, which resolves
 * its connection string as `GLOBAL_CONFIG ?? EDGE_CONFIG` — whichever one
 * Vercel injected when the store was connected to this project (this has
 * been observed to vary). Writes go through the REST API, which needs a
 * Vercel API token — see README for scoping it to this project only.
 */

export const SNAPSHOT_KEY = "instagram_stats_snapshot";

/**
 * Beyond this age a cached snapshot stops being "slightly stale" and starts
 * being misleading, so the UI reverts to the explicit unavailable state.
 */
const SNAPSHOT_MAX_AGE_DAYS = 30;

function storeConfigured(): boolean {
  return Boolean(process.env.GLOBAL_CONFIG || process.env.EDGE_CONFIG);
}

async function readKey<T>(key: string): Promise<T | undefined> {
  if (!storeConfigured()) return undefined;
  try {
    return await getGlobalConfigValue<T>(key);
  } catch (err) {
    console.warn(
      `[instagram-store] read of "${key}" failed:`,
      (err as Error).message,
    );
    return undefined;
  }
}

/**
 * Last known-good stats, or `null` if there aren't any recent enough to show.
 * Returned with `isStale` set so callers can label it honestly.
 */
export async function readStatsSnapshot(): Promise<InstagramStats | null> {
  const raw = await readKey<InstagramStats>(SNAPSHOT_KEY);
  if (!raw || typeof raw !== "object" || typeof raw.username !== "string") {
    return null;
  }

  const capturedAt = new Date(raw.fetchedAt);
  if (Number.isNaN(capturedAt.getTime())) return null;

  const ageDays = (Date.now() - capturedAt.getTime()) / 86_400_000;
  if (ageDays > SNAPSHOT_MAX_AGE_DAYS) return null;

  return { ...raw, isStale: true };
}

type EdgeConfigItem = { key: string; value: unknown };

/**
 * Batch upsert against the documented `global-config` REST path (Edge Config's
 * current name in Vercel's API; the older `edge-config` path is still aliased
 * but this is the one the docs track).
 *
 * Deliberately does not include the response body in thrown errors: Vercel
 * can echo submitted values back, and these errors are relayed to a Discord
 * channel.
 */
async function upsertItems(items: EdgeConfigItem[]): Promise<void> {
  const edgeConfigId = process.env.EDGE_CONFIG_ID;
  const apiToken = process.env.VERCEL_API_TOKEN;
  if (!edgeConfigId || !apiToken) {
    throw new Error(
      "Missing EDGE_CONFIG_ID or VERCEL_API_TOKEN — cannot store the Instagram stats snapshot",
    );
  }

  const url = new URL(
    `https://api.vercel.com/v1/global-config/${edgeConfigId}/items`,
  );
  const teamId = process.env.VERCEL_TEAM_ID;
  if (teamId) url.searchParams.set("teamId", teamId);

  const res = await fetch(url.toString(), {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${apiToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      items: items.map((item) => ({ operation: "upsert", ...item })),
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!res.ok) {
    const code = await extractVercelErrorCode(res);
    throw new Error(
      `Edge Config write failed: HTTP ${res.status}${code ? ` (${code})` : ""}`,
    );
  }
}

/**
 * Pulls only the machine-readable error code out of a Vercel error body.
 * We never surface the raw text, which can echo back submitted values.
 */
async function extractVercelErrorCode(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as { error?: { code?: string } };
    const code = body.error?.code;
    return typeof code === "string" ? code.slice(0, 64) : null;
  } catch {
    return null;
  }
}

export async function writeStatsSnapshot(stats: InstagramStats): Promise<void> {
  // Strip the staleness marker so a snapshot served from cache and then
  // re-saved can't get permanently branded as stale.
  const fresh: InstagramStats = { ...stats };
  delete fresh.isStale;
  await upsertItems([{ key: SNAPSHOT_KEY, value: fresh }]);
}
