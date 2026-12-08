import "server-only";

/**
 * Environment for the Instagram keyword bot. Every variable is prefixed
 * `IG_BOT_` so the bot never reads or writes the site's own `INSTAGRAM_*`
 * settings, which belong to a different Meta app.
 */

export type BotSettings = {
  /** Instagram app ID of Music Ad Creator (990108593430393). */
  appId: string;
  /** Instagram app secret of the same app. Signs webhooks and token exchanges. */
  appSecret: string;
  /** @wompbass's Instagram professional account ID (17841453318104821). */
  accountId: string;
  /**
   * Encrypts the stored access token. IG_BOT_TOKEN_KEY if set, otherwise the
   * site's GATE_SESSION_SECRET. Sharing is safe: lib/crypto-utils derives a
   * separate key per purpose, the same way admin sessions reuse that secret.
   * Changing whichever one is used makes the stored token unreadable, and the
   * fix is to re-run /api/ig-bot/oauth/start.
   */
  tokenKey: string;
  redirectUri: string;
  graphVersion: string;
};

const DEFAULT_REDIRECT_URI = "https://www.djwomp.com/api/ig-bot/oauth/callback";
const DEFAULT_GRAPH_VERSION = "v25.0";

const REQUIRED = [
  "IG_BOT_APP_ID",
  "IG_BOT_APP_SECRET",
  "IG_BOT_ACCOUNT_ID",
] as const;

export type SettingsResult =
  | { ok: true; settings: BotSettings }
  | { ok: false; missing: string[] };

function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function readBotSettings(): SettingsResult {
  const missing: string[] = REQUIRED.filter((name) => !read(name));
  const tokenKey = read("IG_BOT_TOKEN_KEY") ?? read("GATE_SESSION_SECRET");
  if (!tokenKey) missing.push("IG_BOT_TOKEN_KEY (or GATE_SESSION_SECRET)");
  if (missing.length > 0 || !tokenKey) return { ok: false, missing };

  return {
    ok: true,
    settings: {
      appId: read("IG_BOT_APP_ID")!,
      appSecret: read("IG_BOT_APP_SECRET")!,
      accountId: read("IG_BOT_ACCOUNT_ID")!,
      tokenKey,
      redirectUri: read("IG_BOT_OAUTH_REDIRECT_URI") ?? DEFAULT_REDIRECT_URI,
      graphVersion: read("IG_BOT_GRAPH_VERSION") ?? DEFAULT_GRAPH_VERSION,
    },
  };
}

/**
 * The verify token Meta sends back in the webhook subscription handshake.
 * Typed into the Meta dashboard alongside the callback URL. Not a strong
 * secret (every POST is authenticated by its signature instead), but random.
 */
export function readVerifyToken(): string | null {
  return read("IG_BOT_VERIFY_TOKEN") ?? null;
}

/**
 * True when the bot is meant to be running. Until then, a missing token is
 * expected and the daily cron stays quiet instead of alerting.
 */
export function botEnabled(): boolean {
  return process.env.IG_BOT_ENABLED === "true";
}

/**
 * IG_BOT_DRY_RUN=true: match keywords and log what would be sent, but send
 * nothing to Instagram.
 */
export function botDryRun(): boolean {
  return process.env.IG_BOT_DRY_RUN === "true";
}

const DEFAULT_THROTTLE_HOURS = 24;

/**
 * How long after answering someone the bot stays quiet if they send the same
 * keyword again on the same channel (DM or comment). IG_BOT_THROTTLE_HOURS,
 * a whole number; 0 turns the throttle off (handy while testing). Default 24.
 */
export function throttleHours(): number {
  const raw = read("IG_BOT_THROTTLE_HOURS");
  if (raw === undefined) return DEFAULT_THROTTLE_HOURS;
  const hours = Number(raw);
  return Number.isInteger(hours) && hours >= 0 ? hours : DEFAULT_THROTTLE_HOURS;
}
