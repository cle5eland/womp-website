import "server-only";

/**
 * Best-effort Discord alert for the bot, on the site's existing alert
 * webhook. Never throws: a broken alert channel must not hide the failure it
 * reports. Callers redact secrets before passing `message`.
 */
export async function sendBotAlert(message: string): Promise<void> {
  const text = `[ig-bot] ${message}`;
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    console.warn(`${text} (no DISCORD_ALERT_WEBHOOK_URL; alert not sent)`);
    return;
  }
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: text.slice(0, 1900) }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn(`[ig-bot] Discord alert failed: ${(err as Error).name}`);
  }
}
