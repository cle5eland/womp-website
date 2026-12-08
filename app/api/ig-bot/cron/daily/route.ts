import { NextResponse } from "next/server";

import { authorizeCronRequest } from "@/lib/cron-auth";
import { isDatabaseConfigured } from "@/lib/db";
import { pruneSends } from "@/lib/ig-bot/send-store";
import { maintainBotToken } from "@/lib/ig-bot/token-maintenance";

/** How long rows in ig_bot_sends (who got which keyword reply) are kept. */
const KEEP_SENDS_DAYS = 8;

/**
 * Daily cron for the Instagram keyword bot (see `vercel.json`).
 *
 * Keeps the bot's token alive and deletes keyword-reply records older than
 * 8 days. The release-day send job will be added here later.
 *
 * Returns 500 on failure so it also shows up in Vercel's cron failure
 * metrics, alongside the Discord alert.
 */
export async function GET(request: Request) {
  const auth = authorizeCronRequest(request);
  if (!auth.ok) {
    return new NextResponse(auth.message, { status: auth.status });
  }

  const token = await maintainBotToken();
  console.log(
    `[ig-bot] daily cron: token ${token.action}${token.detail ? ` (${token.detail})` : ""}`,
  );

  let pruned: number | null = null;
  let pruneOk = true;
  if (isDatabaseConfigured()) {
    try {
      pruned = await pruneSends(KEEP_SENDS_DAYS);
      console.log(`[ig-bot] daily cron: pruned ${pruned} send record(s)`);
    } catch (err) {
      pruneOk = false;
      console.error(`[ig-bot] daily cron: prune failed (${(err as Error)?.name ?? "error"})`);
    }
  }

  return NextResponse.json(
    { token, pruned },
    { status: token.ok && pruneOk ? 200 : 500 },
  );
}
