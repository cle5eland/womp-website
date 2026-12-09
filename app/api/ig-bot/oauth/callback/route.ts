import { sendBotAlert } from "@/lib/ig-bot/alert";
import {
  exchangeCode,
  exchangeForLongLived,
  getMe,
} from "@/lib/ig-bot/graph";
import { escapeHtml, oauthPage as page, stateMatches } from "@/lib/ig-bot/oauth-page";
import { redactSecrets } from "@/lib/ig-bot/policy";
import { readBotSettings } from "@/lib/ig-bot/settings";
import { saveBotToken } from "@/lib/ig-bot/token-store";

/**
 * Instagram redirects here after the login started at /api/ig-bot/oauth/start.
 *
 * Exchanges the code for a long-lived token, checks that it belongs to
 * @wompbass (IG_BOT_ACCOUNT_ID), and stores it encrypted. The token is never
 * rendered, so nothing sensitive ends up on screen or in browser history.
 */

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;

  const error = params.get("error");
  if (error) {
    const reason = params.get("error_reason") ?? params.get("error_description") ?? "";
    return page(
      400,
      "Instagram login cancelled",
      `<p>${escapeHtml(`${error} ${reason}`.trim())}</p><p><a href="/api/ig-bot/oauth/start">Try again</a></p>`,
    );
  }

  const code = params.get("code");
  if (!code || !stateMatches(request, params.get("state"))) {
    return page(
      400,
      "Login link expired",
      `<p>Start again from <a href="/api/ig-bot/oauth/start">/api/ig-bot/oauth/start</a> (sign in to /admin first).</p>`,
    );
  }

  const result = readBotSettings();
  if (!result.ok) {
    return page(
      500,
      "Bot isn't configured",
      `<p>Missing env: ${escapeHtml(result.missing.join(", "))}</p>`,
    );
  }
  const settings = result.settings;

  let shortLived: string | null = null;
  let longLived: string | null = null;
  try {
    shortLived = (
      await exchangeCode({
        appId: settings.appId,
        appSecret: settings.appSecret,
        redirectUri: settings.redirectUri,
        code,
      })
    ).accessToken;

    const exchanged = await exchangeForLongLived({
      appSecret: settings.appSecret,
      shortLivedToken: shortLived,
    });
    longLived = exchanged.accessToken;

    const me = await getMe(longLived, settings.graphVersion);
    if (me.userId !== settings.accountId) {
      return page(
        403,
        "Wrong Instagram account",
        `<p>You signed in as @${escapeHtml(me.username ?? me.userId)}. The bot only accepts the account in IG_BOT_ACCOUNT_ID. Log out of Instagram, log in as @wompbass, and <a href="/api/ig-bot/oauth/start">try again</a>.</p><p>Nothing was saved.</p>`,
      );
    }

    await saveBotToken(settings.tokenKey, {
      accessToken: longLived,
      igUserId: me.userId,
      username: me.username,
      expiresInSeconds: exchanged.expiresInSeconds,
      now: new Date(),
    });

    const days =
      exchanged.expiresInSeconds !== null
        ? Math.round(exchanged.expiresInSeconds / 86_400)
        : 60;
    console.log(`[ig-bot] token minted for @${me.username ?? me.userId}; ~${days} days`);
    return page(
      200,
      "Instagram bot connected",
      `<p>Saved a token for <strong>@${escapeHtml(me.username ?? me.userId)}</strong>, valid for about ${days} days. The daily cron refreshes it from here on.</p><p>You can close this tab.</p>`,
    );
  } catch (err) {
    const detail = redactSecrets((err as Error).message, [
      code,
      shortLived,
      longLived,
      settings.appSecret,
    ]);
    console.warn(`[ig-bot] token mint failed: ${detail}`);
    await sendBotAlert(`token mint failed: ${detail}`);
    return page(
      502,
      "Couldn't finish the Instagram login",
      `<p>${escapeHtml(detail)}</p><p><a href="/api/ig-bot/oauth/start">Try again</a></p>`,
    );
  }
}
