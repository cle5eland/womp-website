import { NextResponse } from "next/server";

import { authorizeCronRequest } from "@/lib/cron-auth";
import { fetchInstagramStatsLive } from "@/lib/instagram-stats";
import { pingHeartbeat, sendInstagramAlert } from "@/lib/instagram-alerts";
import { writeStatsSnapshot } from "@/lib/instagram-store";

/**
 * Daily health check (see `vercel.json`) for the Instagram stats panel.
 *
 * Exercises the real data path, because a token can die without warning (a
 * password change or a revoked app grant kills it immediately). On success it
 * stores the stats as the last-known-good snapshot, which is what
 * `getInstagramStatsSafe` serves when the live call fails. That's what keeps
 * a token problem off the page entirely.
 *
 * The token is the Instagram keyword bot's. Keeping it refreshed, and
 * alerting when that fails, is the bot's daily cron's job
 * (`/api/ig-bot/cron/daily`), so this route only reads.
 */
export async function GET(request: Request) {
  const auth = authorizeCronRequest(request);
  if (!auth.ok) {
    return new NextResponse(auth.message, { status: auth.status });
  }

  const problems: string[] = [];

  const live = await fetchInstagramStatsLive();
  if (live) {
    try {
      await writeStatsSnapshot(live);
    } catch (err) {
      problems.push(`could not store stats snapshot: ${(err as Error).message}`);
    }
  } else {
    problems.push(
      "the Instagram API returned no usable data (see the [instagram] server logs for the exact error)",
    );
  }

  if (problems.length > 0) {
    const msg = [
      "Instagram health check found problems:",
      ...problems.map((p) => `- ${p}`),
      "The token is the Instagram keyword bot's: check the [ig-bot] daily cron, and re-run /api/ig-bot/oauth/start if the token is dead.",
    ].join("\n");
    console.warn(`[instagram-health] ${problems.join("; ")}`);
    await sendInstagramAlert(msg);
    return NextResponse.json({ ok: false, problems }, { status: 500 });
  }

  // Only ping the external dead-man's-switch on a fully clean run, so a
  // missing ping means "something is wrong" and not merely "cron didn't fire".
  await pingHeartbeat();

  return NextResponse.json({
    ok: true,
    username: live?.username ?? null,
    followersCount: live?.followersCount ?? null,
  });
}
