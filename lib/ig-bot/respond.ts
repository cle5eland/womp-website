import "server-only";

import { sendBotAlert } from "./alert";
import { KEYWORDS } from "./config";
import { GraphError, graphHostFor, replyToComment, sendTextMessage } from "./graph";
import { matchKeyword, pickPublicReply, validateRules, type Channel } from "./keywords";
import { formatGraphCode } from "./policy";
import { claimSend, finishSend, recordPublicReply, type SendStatus } from "./send-store";
import type { BotSettings } from "./settings";
import { mintUrlFor, readActiveToken } from "./token-store";
import { describeEvent, type BotEvent } from "./webhook";

/**
 * Acts on parsed webhook events: replies to keyword DMs and comments.
 *
 * Rules:
 *   - Only the exact text in config.ts is ever sent.
 *   - At most once per event: the row in ig_bot_sends is written before the
 *     send and a send is never retried. A timeout is recorded as "unknown".
 *   - For a comment, the public reply goes up only after the DM was accepted,
 *     so "sent 💜" is never posted for a DM that didn't go out.
 *   - One log line per event, with IDs and the text length, never the text.
 */

const RULE_PROBLEMS = validateRules(KEYWORDS);

type Target = {
  channel: Channel;
  eventKey: string;
  senderId: string;
  text: string;
  recipient: { id: string } | { comment_id: string };
  commentId: string | null;
};

function targetOf(event: BotEvent): Target | null {
  if (event.kind === "dm") {
    return {
      channel: "dm",
      eventKey: `dm:${event.mid}`,
      senderId: event.senderId,
      text: event.text,
      recipient: { id: event.senderId },
      commentId: null,
    };
  }
  if (event.kind === "comment") {
    return {
      channel: "comment",
      eventKey: `comment:${event.commentId}`,
      senderId: event.fromId,
      text: event.text,
      recipient: { comment_id: event.commentId },
      commentId: event.commentId,
    };
  }
  return null;
}

/** Meta refused (failed) vs. we can't tell whether it arrived (unknown). */
function outcomeOf(err: unknown): {
  status: SendStatus;
  code: number | null;
  /** Code and subcode for logs and alerts, e.g. "100/2534037". */
  codeLabel: string;
  message: string;
} {
  if (err instanceof GraphError) {
    return {
      status: err.status === 0 ? "unknown" : "failed",
      code: err.code,
      codeLabel: formatGraphCode(err.code, err.subcode),
      message: err.message,
    };
  }
  return {
    status: "unknown",
    code: null,
    codeLabel: "-",
    message: (err as Error)?.name ?? "error",
  };
}

export async function respondToEvents(
  events: BotEvent[],
  settings: BotSettings,
  options: { dryRun: boolean; throttleHours: number },
): Promise<void> {
  let token: string | null | undefined; // undefined = not loaded yet
  const host = graphHostFor(settings.login);

  for (const event of events) {
    const line = describeEvent(event);
    const target = targetOf(event);
    if (!target) {
      console.log(`[ig-bot] ${line}`);
      continue;
    }

    const rule = matchKeyword(target.text, target.channel, KEYWORDS);
    if (!rule) {
      console.log(`[ig-bot] ${line} action=no-keyword`);
      continue;
    }
    const tag = `${line} keyword=${rule.keyword}`;

    if (RULE_PROBLEMS.length > 0) {
      console.error(`[ig-bot] ${tag} action=skipped (bad keyword config)`);
      await sendBotAlert(`keyword config is invalid, nothing sent: ${RULE_PROBLEMS.join("; ")}`);
      continue;
    }

    try {
      if (!options.dryRun && token === undefined) {
        try {
          token = (await readActiveToken(settings))?.accessToken ?? null;
        } catch (err) {
          console.error(`[ig-bot] token unreadable: ${(err as Error).message}`);
          token = null;
        }
        if (!token) {
          await sendBotAlert(`a keyword message arrived but there's no usable ${settings.login} bot token; nothing sent. Re-run ${mintUrlFor(settings.login)}.`);
        }
      }
      if (!options.dryRun && !token) {
        console.error(`[ig-bot] ${tag} action=skipped (no token)`);
        continue;
      }

      const claim = await claimSend({
        eventKey: target.eventKey,
        channel: target.channel,
        senderId: target.senderId,
        keyword: rule.keyword,
        throttleHours: options.throttleHours,
        dryRun: options.dryRun,
      });
      if (!claim) {
        console.log(`[ig-bot] ${tag} action=duplicate`);
        continue;
      }
      if (claim.status === "throttled") {
        console.log(`[ig-bot] ${tag} action=throttled`);
        continue;
      }
      if (claim.status === "dry-run") {
        const publicNote =
          target.channel === "comment" && rule.publicReplies.length > 0
            ? " +public-reply"
            : "";
        console.log(`[ig-bot] ${tag} action=dry-run (would send dm${publicNote})`);
        continue;
      }

      // Past this point the row says "sending"; whatever happens, it's never retried.
      try {
        await sendTextMessage({
          host,
          token: token!,
          graphVersion: settings.graphVersion,
          accountId: settings.accountId,
          recipient: target.recipient,
          text: rule.dmText,
        });
      } catch (err) {
        const outcome = outcomeOf(err);
        await finishSend(claim.id, outcome.status, outcome.code);
        console.error(`[ig-bot] ${tag} action=dm-${outcome.status} code=${outcome.codeLabel}`);
        await sendBotAlert(`DM ${outcome.status} (${target.channel}, keyword ${rule.keyword}, code ${outcome.codeLabel}): ${outcome.message}`);
        continue;
      }
      await finishSend(claim.id, "sent", null);

      if (!target.commentId) {
        console.log(`[ig-bot] ${tag} action=dm-sent`);
        continue;
      }

      const reply = pickPublicReply(rule);
      if (!reply) {
        console.log(`[ig-bot] ${tag} action=dm-sent`);
        continue;
      }
      try {
        await replyToComment({
          host,
          token: token!,
          graphVersion: settings.graphVersion,
          commentId: target.commentId,
          text: reply,
        });
        await recordPublicReply(claim.id, "sent");
        console.log(`[ig-bot] ${tag} action=dm-sent public-reply=sent`);
      } catch (err) {
        const outcome = outcomeOf(err);
        await recordPublicReply(claim.id, outcome.status);
        console.error(`[ig-bot] ${tag} action=dm-sent public-reply=${outcome.status} code=${outcome.codeLabel}`);
        await sendBotAlert(`public comment reply ${outcome.status} (keyword ${rule.keyword}, code ${outcome.codeLabel}); the DM did go out: ${outcome.message}`);
      }
    } catch (err) {
      // Database trouble or anything unexpected: log, alert, move on.
      console.error(`[ig-bot] ${tag} action=error (${(err as Error)?.name ?? "error"})`);
      await sendBotAlert(`error handling a keyword ${target.channel}: ${(err as Error)?.name ?? "error"}`);
    }
  }
}
