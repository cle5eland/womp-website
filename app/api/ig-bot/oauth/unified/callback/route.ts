import { sendBotAlert } from "@/lib/ig-bot/alert";
import {
  exchangeUnifiedCode,
  getAssignedInstagramAccounts,
  getInstagramAccount,
  subscribeAccountWebhooks,
} from "@/lib/ig-bot/graph";
import { escapeHtml, oauthPage as page, stateMatches } from "@/lib/ig-bot/oauth-page";
import { IG_BOT_WEBHOOK_FIELDS, redactSecrets } from "@/lib/ig-bot/policy";
import { readBotSettings } from "@/lib/ig-bot/settings";
import { saveBotToken } from "@/lib/ig-bot/token-store";

/**
 * Facebook Login for Business redirects here after the Unified login started
 * at /api/ig-bot/oauth/unified/start.
 *
 * Exchanges the code for a Business Integration System User token, checks
 * that @wompbass (IG_BOT_ACCOUNT_ID) is among the accounts it was granted,
 * subscribes that account to this app's `messages` and `comments` webhooks,
 * and stores the token encrypted. The token is never rendered.
 *
 * Minting doesn't switch the bot over: IG_BOT_LOGIN does. Until then,
 * Unified webhooks are verified and logged but not acted on.
 */

const RETRY = `<p><a href="/api/ig-bot/oauth/unified/start">Try again</a> (sign in to /admin first).</p>`;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;

  const error = params.get("error");
  if (error) {
    const reason = params.get("error_reason") ?? params.get("error_description") ?? "";
    return page(
      400,
      "Facebook login cancelled",
      `<p>${escapeHtml(`${error} ${reason}`.trim())}</p>${RETRY}`,
    );
  }

  const code = params.get("code");
  if (!code || !stateMatches(request, params.get("state"))) {
    return page(400, "Login link expired", RETRY);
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
  const unified = settings.unified;
  if (!unified) {
    return page(
      500,
      "Unified login isn't configured",
      "<p>Set IG_BOT_META_APP_ID, IG_BOT_META_APP_SECRET and IG_BOT_LOGIN_CONFIG_ID.</p>",
    );
  }

  let token: string | null = null;
  try {
    const exchanged = await exchangeUnifiedCode({
      graphVersion: settings.graphVersion,
      metaAppId: unified.metaAppId,
      metaAppSecret: unified.metaAppSecret,
      redirectUri: unified.redirectUri,
      code,
    });
    token = exchanged.accessToken;

    const accounts = await getAssignedInstagramAccounts(token, settings.graphVersion);
    const account = accounts.find((a) => a.id === settings.accountId);
    if (!account) {
      const granted = accounts.map((a) => `@${a.username ?? a.id}`).join(", ") || "none";
      return page(
        403,
        "@wompbass wasn't shared",
        `<p>The login granted these Instagram accounts: ${escapeHtml(granted)}. The bot only accepts the account in IG_BOT_ACCOUNT_ID. In the Facebook dialog, choose the Womp business portfolio and tick @wompbass.</p><p>Nothing was saved.</p>${RETRY}`,
      );
    }

    // Prove the token can read the account before trusting it.
    const checked = await getInstagramAccount({
      token,
      graphVersion: settings.graphVersion,
      accountId: settings.accountId,
    });
    const username = checked.username ?? account.username;

    await subscribeAccountWebhooks({
      token,
      graphVersion: settings.graphVersion,
      accountId: settings.accountId,
      fields: IG_BOT_WEBHOOK_FIELDS,
    });

    await saveBotToken(
      settings.tokenKey,
      {
        accessToken: token,
        igUserId: settings.accountId,
        username,
        expiresInSeconds: exchanged.expiresInSeconds,
        now: new Date(),
      },
      "unified",
    );

    const lifetime =
      exchanged.expiresInSeconds === null
        ? "doesn't expire"
        : `expires in about ${Math.round(exchanged.expiresInSeconds / 86_400)} days`;
    const active =
      settings.login === "unified"
        ? "The bot is using Unified login now."
        : "The bot still uses Instagram Login until IG_BOT_LOGIN is set to unified; until then Unified webhooks are only logged.";
    console.log(
      `[ig-bot] unified token minted for @${username ?? settings.accountId}; ${lifetime}; webhooks subscribed (${IG_BOT_WEBHOOK_FIELDS.join(",")})`,
    );
    return page(
      200,
      "Unified login connected",
      `<p>Saved a Unified login token for <strong>@${escapeHtml(username ?? settings.accountId)}</strong> (it ${lifetime}) and subscribed it to ${IG_BOT_WEBHOOK_FIELDS.join(" and ")} webhooks.</p><p>${active}</p><p>You can close this tab.</p>`,
    );
  } catch (err) {
    const detail = redactSecrets((err as Error).message, [
      code,
      token,
      unified.metaAppSecret,
    ]);
    console.warn(`[ig-bot] unified token mint failed: ${detail}`);
    await sendBotAlert(`unified token mint failed: ${detail}`);
    return page(
      502,
      "Couldn't finish the Facebook login",
      `<p>${escapeHtml(detail)}</p>${RETRY}`,
    );
  }
}
