import "server-only";

import { createHash } from "node:crypto";

import { randomToken, seal, sign, unseal, verify } from "@/lib/crypto-utils";
import { type SaveOutcome, libraryOutcome, tokenOutcome } from "@/lib/presave-types";
import { getSessionSecret } from "@/lib/soundcloud-user-auth";

/**
 * Spotify Authorization Code flow for pre-saves, and the two calls it's for.
 *
 * One scope only: `user-library-modify`, which can add to a fan's library but
 * can't read it, follow anyone or touch playlists. Following needs a separate
 * scope on purpose left out: Spotify's policy bans raising follow counts by
 * automation. Tokens are never logged.
 */

export const PRESAVE_SCOPE = "user-library-modify";
export const PRESAVE_OAUTH_COOKIE = "womp_presave_oauth";
export const PRESAVE_COOKIE = "womp_presave";
export const OAUTH_MAX_AGE = 10 * 60;
export const PRESAVE_MAX_AGE = 200 * 24 * 60 * 60;

const OAUTH_PURPOSE = "presave-oauth";
const STATE_PURPOSE = "presave-state";
const TOKEN_PURPOSE = "presave-refresh-token";
const COOKIE_PURPOSE = "presave-cookie";
const TIMEOUT_MS = 10_000;

const isProduction = process.env.NODE_ENV === "production";

/** Tests point these at a stand-in server; production always uses Spotify. */
const ACCOUNTS_BASE =
  (!isProduction && process.env.SPOTIFY_TEST_ACCOUNTS_BASE) ||
  "https://accounts.spotify.com";
export const SPOTIFY_API_BASE =
  (!isProduction && process.env.SPOTIFY_TEST_API_BASE) ||
  "https://api.spotify.com/v1";

export type PresaveConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  sessionSecret: string;
  /** Encrypts stored refresh tokens. */
  tokenKey: string;
};

export function getPresaveConfig(): PresaveConfig | null {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  const sessionSecret = getSessionSecret();
  if (!clientId || !clientSecret || !sessionSecret) return null;
  return {
    clientId,
    clientSecret,
    sessionSecret,
    tokenKey: process.env.SPOTIFY_TOKEN_KEY || sessionSecret,
    // Spotify rejects `localhost`; a loopback redirect must use the IP.
    redirectUri:
      process.env.SPOTIFY_OAUTH_REDIRECT_URI ||
      (isProduction
        ? "https://www.djwomp.com/api/spotify/callback"
        : "http://127.0.0.1:3000/api/spotify/callback"),
  };
}

// ---------- Sign-in ----------

type OauthPayload = { nonce: string; slug: string; verifier: string; at: number };

export function beginPresave(
  slug: string,
  config: PresaveConfig,
): { url: string; cookie: string } {
  const nonce = randomToken(16);
  const verifier = randomToken(48);
  const url = new URL(`${ACCOUNTS_BASE}/authorize`);
  url.search = new URLSearchParams({
    client_id: config.clientId,
    response_type: "code",
    redirect_uri: config.redirectUri,
    scope: PRESAVE_SCOPE,
    state: sign({ nonce, slug }, config.sessionSecret, STATE_PURPOSE),
    code_challenge_method: "S256",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
  }).toString();
  return {
    url: url.toString(),
    cookie: seal(
      { nonce, slug, verifier, at: Date.now() } satisfies OauthPayload,
      config.sessionSecret,
      OAUTH_PURPOSE,
    ),
  };
}

/** The slug a `state` was issued for, for sending errors back to its page. */
export function slugFromPresaveState(
  state: string | null,
  config: PresaveConfig,
): string | null {
  return (
    verify<{ slug: string }>(state, config.sessionSecret, STATE_PURPOSE)?.slug ??
    null
  );
}

/** Proves the callback belongs to a sign-in this browser started. */
export function checkPresaveCallback(
  state: string | null,
  cookie: string | undefined,
  config: PresaveConfig,
): { slug: string; verifier: string } | null {
  const started = unseal<OauthPayload>(cookie, config.sessionSecret, OAUTH_PURPOSE);
  const returned = verify<{ nonce: string; slug: string }>(
    state,
    config.sessionSecret,
    STATE_PURPOSE,
  );
  if (!started || !returned) return null;
  if (started.nonce !== returned.nonce || started.slug !== returned.slug) return null;
  if (Date.now() - started.at > OAUTH_MAX_AGE * 1000) return null;
  return { slug: started.slug, verifier: started.verifier };
}

type TokenBody = {
  access_token?: string;
  refresh_token?: string;
  scope?: string;
  error?: string;
};

async function postToken(
  params: Record<string, string>,
  config: PresaveConfig,
): Promise<{ status: number; body: TokenBody }> {
  const res = await fetch(`${ACCOUNTS_BASE}/api/token`, {
    method: "POST",
    headers: {
      authorization: `Basic ${Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await res.json().catch(() => ({}))) as TokenBody;
  return { status: res.status, body };
}

export type FanGrant =
  | { ok: true; accountId: string; refreshToken: string }
  | { ok: false; reason: "exchange_failed" | "scope_missing" | "not_open" };

/** Finishes sign-in: exchanges the code and finds out whose account it is. */
export async function completePresaveSignIn(
  code: string,
  verifier: string,
  config: PresaveConfig,
): Promise<FanGrant> {
  const { status, body } = await postToken(
    {
      grant_type: "authorization_code",
      code,
      redirect_uri: config.redirectUri,
      code_verifier: verifier,
    },
    config,
  );
  if (status !== 200 || !body.access_token || !body.refresh_token) {
    console.warn(`[presave] code exchange failed: HTTP ${status} ${body.error ?? ""}`);
    return { ok: false, reason: "exchange_failed" };
  }
  if (!body.scope?.split(" ").includes(PRESAVE_SCOPE)) {
    return { ok: false, reason: "scope_missing" };
  }

  const me = await fetch(`${SPOTIFY_API_BASE}/me`, {
    headers: { authorization: `Bearer ${body.access_token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // On the Personal tier, sign-in works for anyone but every API call by
  // someone outside the five-person allowlist is a 403.
  if (me.status === 403) return { ok: false, reason: "not_open" };
  const profile = (await me.json().catch(() => ({}))) as {
    account_id?: string;
    id?: string;
  };
  const accountId = profile.account_id ?? profile.id;
  if (!me.ok || !accountId) {
    console.warn(`[presave] profile lookup failed: HTTP ${me.status}`);
    return { ok: false, reason: "exchange_failed" };
  }
  return { ok: true, accountId, refreshToken: body.refresh_token };
}

// ---------- Release day ----------

export async function refreshFanToken(
  refreshToken: string,
  config: PresaveConfig,
): Promise<
  | { ok: true; accessToken: string; rotated: string | null }
  | { ok: false; outcome: Exclude<SaveOutcome, "done">; error: string }
> {
  try {
    const { status, body } = await postToken(
      { grant_type: "refresh_token", refresh_token: refreshToken },
      config,
    );
    const outcome = tokenOutcome(status, body.error ?? null);
    if (outcome === "ok" && body.access_token) {
      return {
        ok: true,
        accessToken: body.access_token,
        rotated: body.refresh_token ?? null,
      };
    }
    return {
      ok: false,
      outcome: outcome === "ok" ? "retry" : outcome,
      error: `token HTTP ${status} ${body.error ?? ""}`.trim(),
    };
  } catch (err) {
    return { ok: false, outcome: "retry", error: `token ${(err as Error).name}` };
  }
}

export async function saveAlbumForFan(
  albumId: string,
  accessToken: string,
): Promise<{ outcome: SaveOutcome; error: string | null }> {
  try {
    const url = new URL(`${SPOTIFY_API_BASE}/me/library`);
    url.searchParams.set("uris", `spotify:album:${albumId}`);
    const res = await fetch(url, {
      method: "PUT",
      headers: { authorization: `Bearer ${accessToken}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const outcome = libraryOutcome(res.status);
    return {
      outcome,
      error: outcome === "done" ? null : `save HTTP ${res.status}`,
    };
  } catch (err) {
    return { outcome: "retry", error: `save ${(err as Error).name}` };
  }
}

// ---------- Sealed values ----------

export function sealRefreshToken(token: string, config: PresaveConfig): string {
  return seal({ t: token }, config.tokenKey, TOKEN_PURPOSE);
}

export function openRefreshToken(
  sealed: string,
  config: PresaveConfig,
): string | null {
  return unseal<{ t: string }>(sealed, config.tokenKey, TOKEN_PURPOSE)?.t ?? null;
}

/** Remembers in the fan's browser which pre-save is theirs, so they can cancel. */
export function sealPresaveCookie(id: string, secret: string): string {
  return seal({ id }, secret, COOKIE_PURPOSE);
}

export function openPresaveCookie(
  value: string | undefined,
  secret: string,
): string | null {
  return unseal<{ id: string }>(value, secret, COOKIE_PURPOSE)?.id ?? null;
}
