import "server-only";

/**
 * Alerting for the Instagram stats panel: a Discord alert on failure, and a
 * heartbeat ping on a clean run. Used by the daily health cron.
 */

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Best-effort Discord alert. Never throws — a broken alert channel should not
 * mask, or crash on top of, the failure it's reporting.
 */
export async function sendInstagramAlert(message: string): Promise<void> {
  const webhookUrl = process.env.DISCORD_ALERT_WEBHOOK_URL;
  if (!webhookUrl) {
    console.warn(
      "[instagram] no DISCORD_ALERT_WEBHOOK_URL set; alert not sent:",
      message,
    );
    return;
  }
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: message }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.warn(
      "[instagram] failed to send Discord alert:",
      (err as Error).message,
    );
  }
}

/**
 * Optional heartbeat for an external dead-man's-switch (healthchecks.io and
 * similar). Vercel crons only run against the production deployment, so a
 * rollback or a dropped `vercel.json` silently stops all of the monitoring in
 * this repo. An outside service that alerts when pings *stop* is the only
 * thing that catches that class of failure.
 */
export async function pingHeartbeat(): Promise<void> {
  const url = process.env.HEALTHCHECK_PING_URL;
  if (!url) return;
  try {
    await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    console.warn("[instagram] heartbeat ping failed:", (err as Error).message);
  }
}
