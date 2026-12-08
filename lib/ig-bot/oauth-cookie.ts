import "server-only";

/**
 * The OAuth `state` nonce lives in this cookie between /api/ig-bot/oauth/start
 * and the callback.
 *
 * SameSite=Lax, not Strict: the callback is a top-level navigation from
 * instagram.com, and a Strict cookie (like the admin session) is not sent on
 * that request. That is also why the callback can't check the admin session
 * itself; only an admin can reach /start, which is what sets this cookie.
 */
export const IG_BOT_OAUTH_COOKIE = "ig_bot_oauth_state";
export const IG_BOT_OAUTH_COOKIE_PATH = "/api/ig-bot/oauth";
export const IG_BOT_OAUTH_MAX_AGE_SECONDS = 600;
