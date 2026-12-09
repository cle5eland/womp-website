import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Webhook verification and parsing for the Instagram keyword bot.
 *
 * Pure apart from node:crypto, so `node --test` can load it directly (see
 * `webhook.test.ts`). Payload shapes follow Meta's Instagram webhook docs for
 * both login setups. They differ in one known place: a comment's ID is
 * `value.id` under Instagram Login and `value.comment_id` under Unified login.
 * Unified login's `messages` payload isn't documented separately, so it is
 * parsed the same way and `describeShape` logs its structure (keys only) for
 * checking against the real thing.
 */

// ---------------------------------------------------------------------------
// Verification
// ---------------------------------------------------------------------------

/**
 * Checks `X-Hub-Signature-256`: `sha256=` + hex HMAC-SHA256 of the raw request
 * body, keyed with the Instagram app secret. Must be given the body exactly as
 * received, before any JSON parsing.
 */
export function verifySignature(
  rawBody: Uint8Array,
  header: string | null,
  appSecret: string,
): boolean {
  if (!header || !appSecret) return false;
  const [scheme, provided] = header.split("=", 2);
  if (scheme !== "sha256" || !provided || !/^[0-9a-f]{64}$/i.test(provided)) {
    return false;
  }
  // Raw bytes, not a decoded string: Meta signs the exact bytes it sent.
  const expected = createHmac("sha256", appSecret).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(provided, "hex"));
}

/**
 * Meta's subscription handshake (GET). Returns the challenge to echo back,
 * or null when the request should be refused with 403.
 */
export function handshakeChallenge(
  params: URLSearchParams,
  verifyToken: string,
): string | null {
  if (!verifyToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const provided = params.get("hub.verify_token") ?? "";
  const a = Buffer.from(provided, "utf8");
  const b = Buffer.from(verifyToken, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return params.get("hub.challenge");
}

/**
 * Which login setup sent a webhook, from the secret its signature verifies
 * with: the Instagram app secret (Instagram Login) or the Meta app secret
 * (Unified login). Null when neither matches.
 */
export function signatureSource(
  rawBody: Uint8Array,
  header: string | null,
  secrets: { instagram: string; unified: string | null },
): "instagram" | "unified" | null {
  if (verifySignature(rawBody, header, secrets.instagram)) return "instagram";
  if (secrets.unified && verifySignature(rawBody, header, secrets.unified)) {
    return "unified";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

export type IgnoreReason =
  | "other-account"
  | "echo"
  | "from-self"
  | "deleted"
  | "edit"
  | "reaction"
  | "read"
  | "postback"
  | "no-text"
  | "unsupported";

export type BotEvent =
  | {
      kind: "dm";
      /** Message ID: the dedupe key. */
      mid: string;
      /** Instagram-scoped ID of the sender. */
      senderId: string;
      text: string;
      timestamp: number | null;
      /** Set when the fan tapped a quick-reply button we sent. */
      quickReplyPayload: string | null;
      /** True for a reply to one of our stories. */
      isStoryReply: boolean;
    }
  | {
      kind: "comment";
      /** Comment ID: the dedupe key and the private-reply target. */
      commentId: string;
      fromId: string;
      fromUsername: string | null;
      mediaId: string | null;
      /** Set when this is a reply under another comment. */
      parentId: string | null;
      text: string;
    }
  | {
      kind: "ignored";
      reason: IgnoreReason;
      /** What it was, for the log line: "message", "comments", etc. */
      source: string;
    };

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Obj)
    : null;
}

function str(value: unknown): string | null {
  if (typeof value === "string" && value.length > 0) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function parseMessaging(item: Obj, accountId: string): BotEvent {
  const senderId = str(obj(item.sender)?.id);

  if (item.reaction) return { kind: "ignored", reason: "reaction", source: "reaction" };
  if (item.read) return { kind: "ignored", reason: "read", source: "read" };
  if (item.postback) return { kind: "ignored", reason: "postback", source: "postback" };
  if (item.message_edit) return { kind: "ignored", reason: "edit", source: "message_edit" };

  const message = obj(item.message);
  if (!message) return { kind: "ignored", reason: "unsupported", source: "messaging" };

  if (message.is_echo === true) return { kind: "ignored", reason: "echo", source: "message" };
  if (senderId === accountId) return { kind: "ignored", reason: "from-self", source: "message" };
  if (message.is_deleted === true) return { kind: "ignored", reason: "deleted", source: "message" };

  const mid = str(message.mid);
  const text = typeof message.text === "string" ? message.text : "";
  if (!mid || !senderId || text.trim() === "") {
    return { kind: "ignored", reason: "no-text", source: "message" };
  }

  return {
    kind: "dm",
    mid,
    senderId,
    text,
    timestamp: typeof item.timestamp === "number" ? item.timestamp : null,
    quickReplyPayload: str(obj(message.quick_reply)?.payload),
    isStoryReply: Boolean(obj(obj(message.reply_to)?.story)),
  };
}

function parseChange(change: Obj, accountId: string): BotEvent {
  const field = str(change.field) ?? "unknown";
  if (field !== "comments") {
    return { kind: "ignored", reason: "unsupported", source: field };
  }

  const value = obj(change.value);
  const from = obj(value?.from);
  const fromId = str(from?.id);
  // Unified login sends `comment_id`; Instagram Login sends `id`.
  const commentId = str(value?.comment_id) ?? str(value?.id);
  const text = typeof value?.text === "string" ? value.text : "";

  if (fromId === accountId) {
    return { kind: "ignored", reason: "from-self", source: "comments" };
  }
  if (!commentId || !fromId || text.trim() === "") {
    return { kind: "ignored", reason: "no-text", source: "comments" };
  }

  return {
    kind: "comment",
    commentId,
    fromId,
    fromUsername: str(from?.username),
    mediaId: str(obj(value?.media)?.id),
    parentId: str(value?.parent_id),
    text,
  };
}

/**
 * Turns a webhook body into events. Entries for any account other than
 * `accountId` are ignored. Never throws: anything unrecognised becomes an
 * "ignored" event so one odd item can't drop the rest of the batch.
 */
export function parseWebhook(body: unknown, accountId: string): BotEvent[] {
  const root = obj(body);
  if (!root || root.object !== "instagram" || !Array.isArray(root.entry)) {
    return [{ kind: "ignored", reason: "unsupported", source: "body" }];
  }

  const events: BotEvent[] = [];
  for (const rawEntry of root.entry) {
    const entry = obj(rawEntry);
    if (!entry) continue;

    if (str(entry.id) !== accountId) {
      events.push({ kind: "ignored", reason: "other-account", source: "entry" });
      continue;
    }

    if (Array.isArray(entry.messaging)) {
      for (const item of entry.messaging) {
        const parsed = obj(item);
        if (parsed) events.push(parseMessaging(parsed, accountId));
      }
    }
    if (Array.isArray(entry.changes)) {
      for (const change of entry.changes) {
        const parsed = obj(change);
        if (parsed) events.push(parseChange(parsed, accountId));
      }
    }
  }
  return events;
}

/**
 * One log line per event. Never includes message text: only its length and
 * the IDs needed to trace a delivery.
 */
export function describeEvent(event: BotEvent): string {
  switch (event.kind) {
    case "dm":
      return `dm mid=${event.mid} from=${event.senderId} chars=${event.text.length}${event.quickReplyPayload ? " quick_reply" : ""}${event.isStoryReply ? " story_reply" : ""}`;
    case "comment":
      return `comment id=${event.commentId} from=${event.fromId} media=${event.mediaId ?? "?"}${event.parentId ? " reply" : ""} chars=${event.text.length}`;
    case "ignored":
      return `ignored ${event.source} (${event.reason})`;
  }
}

/**
 * The structure of a webhook body with every value removed: object keys,
 * array lengths, and the `field` names of changes. Safe to log (no IDs, no
 * text); used to confirm Unified login's payloads match what the parser
 * expects before the bot acts on them.
 */
export function describeShape(body: unknown, depth = 0): string {
  if (depth > 6) return "…";
  if (Array.isArray(body)) {
    const first = body.length > 0 ? describeShape(body[0], depth + 1) : "";
    return `[${body.length}${first ? ` ${first}` : ""}]`;
  }
  const o = obj(body);
  if (!o) return typeof body;
  const parts = Object.keys(o)
    .sort()
    .map((key) => {
      if (key === "field" && typeof o[key] === "string") return `field=${o[key]}`;
      if (key === "object" && typeof o[key] === "string") return `object=${o[key]}`;
      const child = o[key];
      return child && typeof child === "object"
        ? `${key}:${describeShape(child, depth + 1)}`
        : key;
    });
  return `{${parts.join(",")}}`;
}
