import "server-only";

import { sendBotAlert } from "./alert";
import { getMe, refreshLongLived } from "./graph";
import {
  daysUntil,
  EXPIRY_WARNING_DAYS,
  redactSecrets,
  shouldRefresh,
} from "./policy";
import { botEnabled, readBotSettings } from "./settings";
import { readBotToken, saveBotToken } from "./token-store";

export type MaintenanceResult = {
  ok: boolean;
  action: "not-configured" | "no-token" | "fresh" | "refreshed" | "failed";
  daysLeft?: number | null;
  detail?: string;
};

/**
 * Keeps the bot's token alive. Run daily by /api/ig-bot/cron/daily.
 *
 * An expired Instagram token can't be refreshed, and recovery means running
 * OAuth again by hand, so every failure alerts. Before the bot is switched on
 * (`IG_BOT_ENABLED`), a missing token or missing settings are expected and
 * stay quiet.
 */
export async function maintainBotToken(
  now: Date = new Date(),
): Promise<MaintenanceResult> {
  const enabled = botEnabled();
  const result = readBotSettings();
  if (!result.ok) {
    const detail = `missing env: ${result.missing.join(", ")}`;
    if (enabled) await sendBotAlert(`token check skipped, ${detail}`);
    return { ok: !enabled, action: "not-configured", detail };
  }
  const settings = result.settings;

  let current: Awaited<ReturnType<typeof readBotToken>>;
  try {
    current = await readBotToken(settings.tokenKey);
  } catch (err) {
    const detail = (err as Error).message;
    await sendBotAlert(`token check failed: ${detail}`);
    return { ok: false, action: "failed", detail };
  }

  if (!current) {
    const detail = "no token stored yet; mint one at /api/ig-bot/oauth/start";
    if (enabled) await sendBotAlert(detail);
    return { ok: !enabled, action: "no-token", detail };
  }

  if (!shouldRefresh(current.refreshedAt, now)) {
    const daysLeft = daysUntil(current.expiresAt, now);
    if (daysLeft !== null && daysLeft <= EXPIRY_WARNING_DAYS) {
      await sendBotAlert(
        `token expires in ${daysLeft} days and was not refreshed. Check the daily cron, or re-run /api/ig-bot/oauth/start.`,
      );
    }
    return { ok: true, action: "fresh", daysLeft };
  }

  let newToken: string | null = null;
  try {
    const refreshed = await refreshLongLived(current.accessToken);
    newToken = refreshed.accessToken;

    // Verify before trusting: the new token must work and still belong to
    // @wompbass.
    const me = await getMe(newToken, settings.graphVersion);
    if (me.userId !== settings.accountId) {
      throw new Error(
        `refreshed token belongs to account ${me.userId}, expected ${settings.accountId}`,
      );
    }

    await saveBotToken(settings.tokenKey, {
      accessToken: newToken,
      igUserId: me.userId,
      username: me.username,
      expiresInSeconds: refreshed.expiresInSeconds,
      now,
    });

    const daysLeft =
      refreshed.expiresInSeconds !== null
        ? Math.round(refreshed.expiresInSeconds / 86_400)
        : null;
    console.log(
      `[ig-bot] token refreshed via ${refreshed.usedQueryFallback ? "query parameter (header refused)" : "Authorization header"}; ~${daysLeft ?? 60} days left`,
    );
    return { ok: true, action: "refreshed", daysLeft };
  } catch (err) {
    const detail = redactSecrets((err as Error).message, [
      current.accessToken,
      newToken,
      settings.appSecret,
    ]);
    const daysLeft = daysUntil(current.expiresAt, now);
    console.warn(`[ig-bot] token refresh failed: ${detail}`);
    await sendBotAlert(
      `token refresh failed: ${detail}. Current token has ${daysLeft ?? "unknown"} days left; re-run /api/ig-bot/oauth/start if this keeps failing.`,
    );
    return { ok: false, action: "failed", daysLeft, detail };
  }
}
