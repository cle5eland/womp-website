import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  describeEvent,
  describeShape,
  handshakeChallenge,
  parseWebhook,
  signatureSource,
  verifySignature,
} from "./webhook.ts";

const SECRET = "test-app-secret";
const ACCOUNT = "17841453318104821";
const FAN = "987654321";

function bytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

function signed(body: string, secret = SECRET): string {
  return `sha256=${createHmac("sha256", secret).update(body, "utf8").digest("hex")}`;
}

describe("verifySignature", () => {
  const body = JSON.stringify({ object: "instagram", entry: [], note: "dontstop 🔊" });

  it("accepts the right signature over the raw bytes", () => {
    assert.equal(verifySignature(bytes(body), signed(body), SECRET), true);
  });

  it("rejects a wrong secret, a changed body, and malformed headers", () => {
    assert.equal(verifySignature(bytes(body), signed(body, "other"), SECRET), false);
    assert.equal(verifySignature(bytes(body + " "), signed(body), SECRET), false);
    assert.equal(verifySignature(bytes(body), null, SECRET), false);
    assert.equal(verifySignature(bytes(body), "sha1=abc", SECRET), false);
    assert.equal(verifySignature(bytes(body), "sha256=nothex", SECRET), false);
    assert.equal(verifySignature(bytes(body), signed(body), ""), false);
  });
});

describe("signatureSource", () => {
  const body = JSON.stringify({ object: "instagram", entry: [] });
  const META = "meta-app-secret";

  it("tells the two login setups apart by their secret", () => {
    const secrets = { instagram: SECRET, unified: META };
    assert.equal(signatureSource(bytes(body), signed(body, SECRET), secrets), "instagram");
    assert.equal(signatureSource(bytes(body), signed(body, META), secrets), "unified");
    assert.equal(signatureSource(bytes(body), signed(body, "nope"), secrets), null);
  });

  it("refuses Meta-app signatures while Unified login isn't configured", () => {
    const secrets = { instagram: SECRET, unified: null };
    assert.equal(signatureSource(bytes(body), signed(body, META), secrets), null);
  });
});

describe("handshakeChallenge", () => {
  const params = (mode: string, token: string) =>
    new URLSearchParams({ "hub.mode": mode, "hub.verify_token": token, "hub.challenge": "1158201444" });

  it("echoes the challenge for the right token", () => {
    assert.equal(handshakeChallenge(params("subscribe", "vt"), "vt"), "1158201444");
  });

  it("refuses a wrong token, wrong mode, or no configured token", () => {
    assert.equal(handshakeChallenge(params("subscribe", "nope"), "vt"), null);
    assert.equal(handshakeChallenge(params("unsubscribe", "vt"), "vt"), null);
    assert.equal(handshakeChallenge(params("subscribe", ""), ""), null);
  });
});

function messaging(item: object, entryId = ACCOUNT) {
  return { object: "instagram", entry: [{ id: entryId, time: 1, messaging: [item] }] };
}

describe("parseWebhook: messages", () => {
  it("parses a DM", () => {
    const [event] = parseWebhook(
      messaging({
        sender: { id: FAN },
        recipient: { id: ACCOUNT },
        timestamp: 1765000000000,
        message: { mid: "mid.1", text: "DontStop!" },
      }),
      ACCOUNT,
    );
    assert.deepEqual(event, {
      kind: "dm",
      mid: "mid.1",
      senderId: FAN,
      text: "DontStop!",
      timestamp: 1765000000000,
      quickReplyPayload: null,
      isStoryReply: false,
    });
  });

  it("keeps quick-reply payloads and marks story replies", () => {
    const [event] = parseWebhook(
      messaging({
        sender: { id: FAN },
        message: {
          mid: "mid.2",
          text: "send it",
          quick_reply: { payload: "dontstop" },
          reply_to: { story: { id: "s1", url: "https://x" } },
        },
      }),
      ACCOUNT,
    );
    assert.equal(event.kind, "dm");
    if (event.kind === "dm") {
      assert.equal(event.quickReplyPayload, "dontstop");
      assert.equal(event.isStoryReply, true);
    }
  });

  const ignored: Array<[string, object, string]> = [
    ["echo", { sender: { id: ACCOUNT }, message: { mid: "m", text: "hi", is_echo: true } }, "echo"],
    ["from self", { sender: { id: ACCOUNT }, message: { mid: "m", text: "hi" } }, "from-self"],
    ["deleted", { sender: { id: FAN }, message: { mid: "m", is_deleted: true } }, "deleted"],
    ["attachment only", { sender: { id: FAN }, message: { mid: "m", attachments: [{ type: "image" }] } }, "no-text"],
    ["reaction", { sender: { id: FAN }, reaction: { mid: "m", action: "react", emoji: "❤️" } }, "reaction"],
    ["read receipt", { sender: { id: FAN }, read: { mid: "m" } }, "read"],
    ["edit", { sender: { id: FAN }, message_edit: { mid: "m", text: "x" } }, "edit"],
    ["postback", { sender: { id: FAN }, postback: { payload: "x" } }, "postback"],
  ];
  for (const [name, item, reason] of ignored) {
    it(`ignores ${name}`, () => {
      const [event] = parseWebhook(messaging(item), ACCOUNT);
      assert.equal(event.kind, "ignored");
      if (event.kind === "ignored") assert.equal(event.reason, reason);
    });
  }

  it("ignores entries for another account", () => {
    const [event] = parseWebhook(
      messaging({ sender: { id: FAN }, message: { mid: "m", text: "hi" } }, "111"),
      ACCOUNT,
    );
    assert.deepEqual(event, { kind: "ignored", reason: "other-account", source: "entry" });
  });
});

function comment(value: object, field = "comments") {
  return { object: "instagram", entry: [{ id: ACCOUNT, time: 1, changes: [{ field, value }] }] };
}

describe("parseWebhook: comments", () => {
  it("parses a comment", () => {
    const [event] = parseWebhook(
      comment({
        from: { id: FAN, username: "fan" },
        media: { id: "m1", media_product_type: "REELS" },
        id: "c1",
        text: "dontstop",
      }),
      ACCOUNT,
    );
    assert.deepEqual(event, {
      kind: "comment",
      commentId: "c1",
      fromId: FAN,
      fromUsername: "fan",
      mediaId: "m1",
      parentId: null,
      text: "dontstop",
    });
  });

  it("reads Unified login's comment_id", () => {
    const [event] = parseWebhook(
      comment({
        from: { id: FAN, username: "fan" },
        media: { id: "m1" },
        comment_id: "c9",
        parent_id: "c1",
        text: "DONTSTOP",
      }),
      ACCOUNT,
    );
    assert.equal(event.kind === "comment" && event.commentId, "c9");
    assert.equal(event.kind === "comment" && event.parentId, "c1");
  });

  it("ignores our own comments and other fields", () => {
    const [own] = parseWebhook(
      comment({ from: { id: ACCOUNT, username: "wompbass" }, id: "c2", text: "sent!" }),
      ACCOUNT,
    );
    assert.equal(own.kind === "ignored" && own.reason, "from-self");

    const [other] = parseWebhook(comment({ id: "x" }, "mentions"), ACCOUNT);
    assert.deepEqual(other, { kind: "ignored", reason: "unsupported", source: "mentions" });
  });

  it("survives junk without throwing", () => {
    assert.equal(parseWebhook(null, ACCOUNT)[0].kind, "ignored");
    assert.equal(parseWebhook({ object: "page", entry: [] }, ACCOUNT)[0].kind, "ignored");
    assert.deepEqual(
      parseWebhook({ object: "instagram", entry: [null, 3, { id: ACCOUNT, changes: [null] }] }, ACCOUNT),
      [],
    );
  });
});

describe("describeEvent", () => {
  it("never includes message text", () => {
    const [event] = parseWebhook(
      messaging({ sender: { id: FAN }, message: { mid: "mid.9", text: "my secret plans" } }),
      ACCOUNT,
    );
    const line = describeEvent(event);
    assert.ok(!line.includes("secret"));
    assert.equal(line, `dm mid=mid.9 from=${FAN} chars=15`);
  });
});

describe("describeShape", () => {
  it("keeps the structure and drops every value", () => {
    const body = comment({
      from: { id: FAN, username: "fan" },
      comment_id: "c9",
      text: "my secret plans",
    });
    const shape = describeShape(body);
    assert.equal(
      shape,
      "{entry:[1 {changes:[1 {field=comments,value:{comment_id,from:{id,username},text}}],id,time}],object=instagram}",
    );
    assert.ok(!shape.includes("secret"));
    assert.ok(!shape.includes(FAN));
  });
});
