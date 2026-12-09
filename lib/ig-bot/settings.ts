import "server-only";

/**
 * Environment for the Instagram keyword bot. Every variable is prefixed
 * `IG_BOT_`. The site's Instagram stats panel reads the same token, so these
 * settings power both.
 *
 * Two Meta login setups are supported while the bot moves between them:
 *   - "instagram": Instagram API with Instagram Login (graph.instagram.com,
 *     Instagram app ID and secret). The original setup.
 *   - "unified": Instagram API with Unified login (Facebook Login for
 *     Business, graph.facebook.com, the Meta app ID and secret).
 * IG_BOT_LOGIN picks the active one. Webhooks from the other setup are
 * verified and logged but never acted on, so the bot never answers twice.
 */

export type BotLogin = "instagram" | "unified";

/** Meta app values for Unified login. All three are set, or none. */
export type UnifiedSettings = {
  /** Meta app ID of the "womp" app (613955237848177). Not secret. */
  metaAppId: string;
  /** Meta app secret (App settings → Basic). Signs Unified webhooks too. */
  metaAppSecret: string;
  /** ID of the Facebook Login for Business configuration. Not secret. */
  configId: string;
  redirectUri: string;
};

export type BotSettings = {
  /** Instagram app ID of the "womp" Meta app (990108593430393). */
  appId: string;
  /** Instagram app secret of the same app. Signs Instagram Login webhooks and token exchanges. */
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
  /** Which setup sends replies and serves the stats panel. */
  login: BotLogin;
  /** Null until all of IG_BOT_META_APP_ID/_SECRET and IG_BOT_LOGIN_CONFIG_ID are set. */
  unified: UnifiedSettings | null;
};

const DEFAULT_REDIRECT_URI = "https://www.djwomp.com/api/ig-bot/oauth/callback";
const DEFAULT_UNIFIED_REDIRECT_URI =
  "https://www.djwomp.com/api/ig-bot/oauth/unified/callback";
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

const UNIFIED_VARS = [
  "IG_BOT_META_APP_ID",
  "IG_BOT_META_APP_SECRET",
  "IG_BOT_LOGIN_CONFIG_ID",
] as const;

function readUnified(): { unified: UnifiedSettings | null; missing: string[] } {
  const missing: string[] = UNIFIED_VARS.filter((name) => !read(name));
  if (missing.length > 0) return { unified: null, missing };
  return {
    unified: {
      metaAppId: read("IG_BOT_META_APP_ID")!,
      metaAppSecret: read("IG_BOT_META_APP_SECRET")!,
      configId: read("IG_BOT_LOGIN_CONFIG_ID")!,
      redirectUri:
        read("IG_BOT_UNIFIED_REDIRECT_URI") ?? DEFAULT_UNIFIED_REDIRECT_URI,
    },
    missing: [],
  };
}

/** IG_BOT_LOGIN=unified switches to Unified login; anything else is "instagram". */
function readLogin(): BotLogin {
  return read("IG_BOT_LOGIN") === "unified" ? "unified" : "instagram";
}

export function readBotSettings(): SettingsResult {
  const missing: string[] = REQUIRED.filter((name) => !read(name));
  const tokenKey = read("IG_BOT_TOKEN_KEY") ?? read("GATE_SESSION_SECRET");
  if (!tokenKey) missing.push("IG_BOT_TOKEN_KEY (or GATE_SESSION_SECRET)");
  const login = readLogin();
  const unified = readUnified();
  // Unified login can't run on half its settings; the Instagram setup can
  // run without any of them.
  if (login === "unified") missing.push(...unified.missing);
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
      login,
      unified: unified.unified,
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
