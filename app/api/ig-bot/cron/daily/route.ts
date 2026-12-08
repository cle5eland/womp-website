import { NextResponse } from "next/server";

import { authorizeCronRequest } from "@/lib/cron-auth";
import { maintainBotToken } from "@/lib/ig-bot/token-maintenance";

/**
 * Daily cron for the Instagram keyword bot (see `vercel.json`).
 *
 * Phase 1: keeps the bot's token alive. Later phases add pruning of handled
 * webhook IDs and the release-day send job here.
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
  return NextResponse.json({ token }, { status: token.ok ? 200 : 500 });
}
