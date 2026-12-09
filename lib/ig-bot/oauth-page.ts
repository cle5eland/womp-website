import "server-only";

import { NextResponse } from "next/server";

import {
  IG_BOT_OAUTH_COOKIE,
  IG_BOT_OAUTH_COOKIE_PATH,
} from "./oauth-cookie";
import { safeEqual } from "@/lib/crypto-utils";

/**
 * Shared pieces of the bot's two OAuth callbacks (Instagram Login and
 * Unified login): the result page and the `state` check.
 */

/**
 * A small HTML result page. Never contains a token. Clears the state cookie,
 * so each login link works once.
 */
export function oauthPage(status: number, title: string, body: string): NextResponse {
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" /><title>${title}</title></head>
<body style="font-family: system-ui; max-width: 40rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5;">
<h1>${title}</h1>${body}
</body></html>`;
  const res = new NextResponse(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    },
  });
  res.cookies.set(IG_BOT_OAUTH_COOKIE, "", {
    path: IG_BOT_OAUTH_COOKIE_PATH,
    maxAge: 0,
  });
  return res;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** True when the `state` param matches the nonce cookie set by the start route. */
export function stateMatches(request: Request, state: string | null): boolean {
  const cookieHeader = request.headers.get("cookie") ?? "";
  const expected = cookieHeader
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${IG_BOT_OAUTH_COOKIE}=`))
    ?.slice(IG_BOT_OAUTH_COOKIE.length + 1);
  return Boolean(state && expected && safeEqual(state, expected));
}
