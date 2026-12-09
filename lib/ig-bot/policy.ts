/**
 * Pure helpers for the Instagram keyword bot: no I/O, no env, no imports, so
 * `node --test` can load them directly (see `policy.test.ts`).
 */

/** Scopes the bot's token is minted with. Nothing else is requested. */
export const IG_BOT_SCOPES = [
  "instagram_business_basic",
  "instagram_business_manage_messages",
  "instagram_business_manage_comments",
] as const;

const DAY_MS = 86_400_000;

/**
 * Meta only refreshes a long-lived token once it is at least 24 hours old.
 * The daily cron refreshes as soon as that is allowed, so the token always has
 * close to 60 days left and a few missed runs are harmless.
 */
export const REFRESH_MIN_AGE_MS = DAY_MS;

/** Alert when the token is this close to expiring (refresh is failing). */
export const EXPIRY_WARNING_DAYS = 14;

export function shouldRefresh(refreshedAt: Date, now: Date): boolean {
  return now.getTime() - refreshedAt.getTime() >= REFRESH_MIN_AGE_MS;
}

/** Whole days until `expiresAt` (negative once expired), or null if unknown. */
export function daysUntil(expiresAt: Date | null, now: Date): number | null {
  if (!expiresAt) return null;
  return Math.floor((expiresAt.getTime() - now.getTime()) / DAY_MS);
}

export function expiresAtFrom(
  expiresInSeconds: number | null | undefined,
  now: Date,
): Date | null {
  if (typeof expiresInSeconds !== "number" || !Number.isFinite(expiresInSeconds)) {
    return null;
  }
  return new Date(now.getTime() + expiresInSeconds * 1000);
}

/**
 * Removes secrets from text bound for logs or Discord. Meta sometimes echoes
 * the token in error messages.
 */
export function redactSecrets(
  text: string,
  secrets: ReadonlyArray<string | null | undefined>,
): string {
  return secrets.reduce<string>((acc, secret) => {
    if (!secret || secret.length < 8) return acc;
    return acc.split(secret).join("[redacted]");
  }, text);
}

export function buildAuthorizeUrl(input: {
  appId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://www.instagram.com/oauth/authorize");
  url.searchParams.set("client_id", input.appId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", IG_BOT_SCOPES.join(","));
  url.searchParams.set("state", input.state);
  return url.toString();
}

/** Webhook fields the bot subscribes @wompbass to under Unified login. */
export const IG_BOT_WEBHOOK_FIELDS = ["messages", "comments"] as const;

/**
 * Unified login's authorization dialog (Facebook Login for Business). The
 * permissions come from the login configuration (`config_id`), which replaces
 * `scope`; the redirect URI must match the one saved with that configuration.
 */
export function buildUnifiedAuthorizeUrl(input: {
  metaAppId: string;
  configId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://www.facebook.com/dialog/oauth");
  url.searchParams.set("client_id", input.metaAppId);
  url.searchParams.set("config_id", input.configId);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", input.state);
  return url.toString();
}

/**
 * Meta's error code for logs and alerts, with the subcode when there is one:
 * "100/2534037" (another app owns the conversation) reads differently from a
 * bare "100". "-" when Meta gave no code (network errors and the like).
 */
export function formatGraphCode(code: number | null, subcode: number | null): string {
  if (code === null) return "-";
  return subcode === null ? String(code) : `${code}/${subcode}`;
}
