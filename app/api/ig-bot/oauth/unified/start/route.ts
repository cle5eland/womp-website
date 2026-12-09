import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import { randomToken } from "@/lib/crypto-utils";
import {
  IG_BOT_OAUTH_COOKIE,
  IG_BOT_OAUTH_COOKIE_PATH,
  IG_BOT_OAUTH_MAX_AGE_SECONDS,
} from "@/lib/ig-bot/oauth-cookie";
import { buildUnifiedAuthorizeUrl } from "@/lib/ig-bot/policy";
import { readBotSettings } from "@/lib/ig-bot/settings";

/**
 * Starts the one-time Unified login (Facebook Login for Business) that mints
 * the bot's Unified token. The Instagram Login flow at /api/ig-bot/oauth/start
 * is untouched; IG_BOT_LOGIN decides which token the bot uses.
 *
 * Admins only (sign in at /admin/login first). The token is stored by the
 * callback and never shown in the browser. Safe to re-run: a new token
 * replaces the stored Unified one.
 */
export async function GET(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }

  const result = readBotSettings();
  if (!result.ok) {
    return new NextResponse(
      `Instagram bot isn't configured. Missing env: ${result.missing.join(", ")}`,
      { status: 500 },
    );
  }
  const unified = result.settings.unified;
  if (!unified) {
    return new NextResponse(
      "Unified login isn't configured. Set IG_BOT_META_APP_ID, IG_BOT_META_APP_SECRET and IG_BOT_LOGIN_CONFIG_ID.",
      { status: 500 },
    );
  }

  const state = randomToken(24);
  const response = NextResponse.redirect(
    buildUnifiedAuthorizeUrl({
      metaAppId: unified.metaAppId,
      configId: unified.configId,
      redirectUri: unified.redirectUri,
      state,
    }),
  );
  response.cookies.set(IG_BOT_OAUTH_COOKIE, state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: IG_BOT_OAUTH_COOKIE_PATH,
    maxAge: IG_BOT_OAUTH_MAX_AGE_SECONDS,
  });
  return response;
}
