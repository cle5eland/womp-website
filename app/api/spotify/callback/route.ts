import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getLiveCampaign, savePresave } from "@/lib/presave-store";
import { cookieOptions } from "@/lib/soundcloud-user-auth";
import {
  PRESAVE_COOKIE,
  PRESAVE_MAX_AGE,
  PRESAVE_OAUTH_COOKIE,
  checkPresaveCallback,
  completePresaveSignIn,
  getPresaveConfig,
  sealPresaveCookie,
  sealRefreshToken,
  slugFromPresaveState,
} from "@/lib/spotify-user-auth";

/**
 * Where Spotify returns a fan. Must match the app's redirect URI exactly.
 * Problems go back to the pre-save page as an `error` code, never as JSON.
 */
export async function GET(request: Request) {
  const config = getPresaveConfig();
  if (!config) {
    return NextResponse.redirect(new URL("/", request.url));
  }
  const { origin } = new URL(config.redirectUri);
  const params = new URL(request.url).searchParams;
  const state = params.get("state");

  const back = (slug: string | null, error?: string) => {
    const url = new URL(slug ? `/presave/${encodeURIComponent(slug)}` : "/", origin);
    if (error) url.searchParams.set("error", error);
    const response = NextResponse.redirect(url);
    response.cookies.delete(PRESAVE_OAUTH_COOKIE);
    return response;
  };

  const claimedSlug = slugFromPresaveState(state, config);
  if (params.get("error")) {
    return back(
      claimedSlug,
      params.get("error") === "access_denied" ? "denied" : "failed",
    );
  }

  const jar = await cookies();
  const checked = checkPresaveCallback(
    state,
    jar.get(PRESAVE_OAUTH_COOKIE)?.value,
    config,
  );
  const code = params.get("code");
  if (!checked || !code) return back(claimedSlug, "expired");

  try {
    const campaign = await getLiveCampaign(checked.slug);
    if (!campaign || campaign.released) return back(checked.slug);

    const grant = await completePresaveSignIn(code, checked.verifier, config);
    if (!grant.ok) return back(checked.slug, grant.reason);

    const id = await savePresave({
      campaignId: campaign.id,
      accountId: grant.accountId,
      sealedToken: sealRefreshToken(grant.refreshToken, config),
    });
    const response = back(checked.slug);
    response.cookies.set(
      PRESAVE_COOKIE,
      sealPresaveCookie(id, config.sessionSecret),
      cookieOptions(PRESAVE_MAX_AGE),
    );
    return response;
  } catch (err) {
    console.error("[presave] callback failed:", (err as Error).message);
    return back(checked.slug, "failed");
  }
}
