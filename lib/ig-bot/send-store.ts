import "server-only";

import { requireDb } from "@/lib/db";

import type { Channel } from "./keywords";

/**
 * The `ig_bot_sends` table (db/migrations/0005_ig_bot_sends.sql): dedupe,
 * throttle and the outcome of every keyword reply.
 */

export type ClaimStatus = "sending" | "throttled" | "dry-run";
export type SendStatus = "sent" | "failed" | "unknown";

/** Statuses that count as "already answered" for the throttle. */
const ANSWERED = ["sending", "sent", "unknown"];

/**
 * Records that the bot is about to act on an event, before any send.
 *
 * Returns null when this event already has a row (Meta delivered the webhook
 * again), so it's never acted on twice. Otherwise returns what to do:
 * "throttled" if the same person got this keyword on this channel within
 * `throttleHours`, "dry-run" if `dryRun`, else "sending".
 *
 * A per-person advisory lock makes the throttle check and the insert one
 * step, so two quick keyword messages can't both get through.
 */
export async function claimSend(input: {
  eventKey: string;
  channel: Channel;
  senderId: string;
  keyword: string;
  throttleHours: number;
  dryRun: boolean;
}): Promise<{ id: number; status: ClaimStatus } | null> {
  const sql = requireDb();
  return sql.begin(async (tx) => {
    const lockKey = `ig-bot:${input.senderId}:${input.keyword}:${input.channel}`;
    await tx`select pg_advisory_xact_lock(hashtext(${lockKey}))`;

    let status: ClaimStatus = input.dryRun ? "dry-run" : "sending";
    if (input.throttleHours > 0) {
      const recent = await tx<{ found: boolean }[]>`
        select exists (
          select 1 from ig_bot_sends
          where sender_id = ${input.senderId}
            and keyword   = ${input.keyword}
            and channel   = ${input.channel}
            and status    in ${tx(ANSWERED)}
            and created_at > now() - make_interval(hours => ${input.throttleHours}::int)
        ) as found
      `;
      if (recent[0]?.found) status = "throttled";
    }

    const rows = await tx<{ id: string }[]>`
      insert into ig_bot_sends (event_key, channel, sender_id, keyword, status)
      values (${input.eventKey}, ${input.channel}, ${input.senderId}, ${input.keyword}, ${status})
      on conflict (event_key) do nothing
      returning id
    `;
    const row = rows[0];
    return row ? { id: Number(row.id), status } : null;
  });
}

export async function finishSend(
  id: number,
  status: SendStatus,
  errorCode: number | null,
): Promise<void> {
  const sql = requireDb();
  await sql`
    update ig_bot_sends
    set status = ${status}, error_code = ${errorCode}, updated_at = now()
    where id = ${id}
  `;
}

export async function recordPublicReply(
  id: number,
  status: SendStatus,
): Promise<void> {
  const sql = requireDb();
  await sql`
    update ig_bot_sends
    set public_reply_status = ${status}, updated_at = now()
    where id = ${id}
  `;
}

/** Deletes rows older than `days`. Returns how many were removed. */
export async function pruneSends(days: number): Promise<number> {
  const sql = requireDb();
  const result = await sql`
    delete from ig_bot_sends
    where created_at < now() - make_interval(days => ${days}::int)
  `;
  return result.count;
}
