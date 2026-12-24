import { NextResponse } from "next/server";

import { isDatabaseConfigured } from "@/lib/db";
import { getLiveCampaign } from "@/lib/presave-store";
import { cookieOptions } from "@/lib/soundcloud-user-auth";
import {
  OAUTH_MAX_AGE,
  PRESAVE_OAUTH_COOKIE,
  beginPresave,
  getPresaveConfig,
} from "@/lib/spotify-user-auth";

/** Sends a fan to Spotify to approve one pre-save. */
export async function GET(
  request: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  const config = getPresaveConfig();
  const origin = config
    ? new URL(config.redirectUri).origin
    : new URL(request.url).origin;
  const page = new URL(`/presave/${encodeURIComponent(slug)}`, origin);

  if (!config || !isDatabaseConfigured()) {
    page.searchParams.set("error", "not_configured");
    return NextResponse.redirect(page);
  }

  // Spotify sends the fan back to one fixed host, and the cookie set below
  // only exists on the host that set it, so start from the same one.
  const { host } = new URL(config.redirectUri);
  if (request.headers.get("host") !== host) {
    return NextResponse.redirect(
      new URL(`/api/presave/${encodeURIComponent(slug)}/connect`, origin),
    );
  }

  const campaign = await getLiveCampaign(slug);
  // The page itself shows "not found" or "out now".
  if (!campaign || campaign.released) return NextResponse.redirect(page);

  const { url, cookie } = beginPresave(slug, config);
  const response = NextResponse.redirect(url);
  response.cookies.set(PRESAVE_OAUTH_COOKIE, cookie, cookieOptions(OAUTH_MAX_AGE));
  return response;
}
