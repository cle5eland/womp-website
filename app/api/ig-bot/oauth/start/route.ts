import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import { randomToken } from "@/lib/crypto-utils";
import {
  IG_BOT_OAUTH_COOKIE,
  IG_BOT_OAUTH_COOKIE_PATH,
  IG_BOT_OAUTH_MAX_AGE_SECONDS,
} from "@/lib/ig-bot/oauth-cookie";
import { buildAuthorizeUrl } from "@/lib/ig-bot/policy";
import { readBotSettings } from "@/lib/ig-bot/settings";

/**
 * Starts the one-time Instagram login that mints the bot's token.
 *
 * Admins only (sign in at /admin/login first). The token is stored by the
 * callback and never shown in the browser. Safe to re-run: a new token simply
 * replaces the stored one.
 */
export async function GET(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    const login = new URL("/admin/login", request.url);
    return NextResponse.redirect(login);
  }

  const result = readBotSettings();
  if (!result.ok) {
    return new NextResponse(
      `Instagram bot isn't configured. Missing env: ${result.missing.join(", ")}`,
      { status: 500 },
    );
  }

  const state = randomToken(24);
  const response = NextResponse.redirect(
    buildAuthorizeUrl({
      appId: result.settings.appId,
      redirectUri: result.settings.redirectUri,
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
