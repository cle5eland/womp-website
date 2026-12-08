import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KEYWORDS, type KeywordRule } from "./config.ts";
import { matchKeyword, normalize, pickPublicReply, validateRules } from "./keywords.ts";
import { parseWebhook } from "./webhook.ts";

const ACCOUNT = "17841453318104821";

describe("approved keyword config", () => {
  it("is valid", () => {
    assert.deepEqual(validateRules(KEYWORDS), []);
  });

  it("has exactly the text Quin approved for DONTSTOP", () => {
    const rule = KEYWORDS.find((r) => r.keyword === "dontstop");
    assert.ok(rule);
    assert.equal(
      rule.dmText,
      "Yo thanks for the support! Here's the new tune: https://hypeddit.com/wompbass/dontstop",
    );
    assert.deepEqual(rule.publicReplies, [
      "sent 💜",
      "gotchu, check your DMs 💜",
      "eyy thanks for the support, sent! 💜",
    ]);
    assert.deepEqual(rule.triggers, { dm: true, comment: true });
  });
});

describe("matchKeyword", () => {
  for (const text of [
    "DONTSTOP",
    "dontstop",
    "DontStop",
    "yo DONTSTOP!!",
    "#dontstop 🔥",
    "send me the dontstop link",
    "ＤＯＮＴＳＴＯＰ", // full-width letters
  ]) {
    it(`matches ${JSON.stringify(text)} in DMs and comments`, () => {
      assert.equal(matchKeyword(text, "dm", KEYWORDS)?.keyword, "dontstop");
      assert.equal(matchKeyword(text, "comment", KEYWORDS)?.keyword, "dontstop");
    });
  }

  for (const text of ["dont stop", "don't stop", "stop", "", "fire tune"]) {
    it(`doesn't match ${JSON.stringify(text)}`, () => {
      assert.equal(matchKeyword(text, "dm", KEYWORDS), null);
    });
  }

  it("respects a rule's channel switches", () => {
    const rules: KeywordRule[] = [
      { keyword: "demo", dmText: "x", triggers: { dm: true, comment: false }, publicReplies: [] },
    ];
    assert.equal(matchKeyword("DEMO", "dm", rules)?.keyword, "demo");
    assert.equal(matchKeyword("DEMO", "comment", rules), null);
  });

  it("normalizes case and width", () => {
    assert.equal(normalize("ＤontＳtop"), "dontstop");
  });
});

describe("pickPublicReply", () => {
  const rule = KEYWORDS[0];

  it("can pick each option", () => {
    const n = rule.publicReplies.length;
    const picked = new Set(
      Array.from({ length: n }, (_, i) => pickPublicReply(rule, () => (i + 0.5) / n)),
    );
    assert.deepEqual([...picked].sort(), [...rule.publicReplies].sort());
  });

  it("stays in range at the edges", () => {
    assert.equal(pickPublicReply(rule, () => 0), rule.publicReplies[0]);
    assert.equal(pickPublicReply(rule, () => 0.999999), rule.publicReplies.at(-1));
    assert.equal(pickPublicReply(rule, () => 1), rule.publicReplies.at(-1));
  });

  it("returns null with no public replies", () => {
    assert.equal(
      pickPublicReply({ ...rule, publicReplies: [] }),
      null,
    );
  });
});

describe("validateRules", () => {
  const base: KeywordRule = {
    keyword: "song",
    dmText: "link",
    triggers: { dm: true, comment: true },
    publicReplies: ["sent"],
  };

  it("flags a public reply that would trigger the bot again", () => {
    const problems = validateRules([{ ...base, publicReplies: ["here's the SONG"] }]);
    assert.equal(problems.length, 1);
  });

  it("flags duplicates, empty text and over-long DMs", () => {
    assert.ok(validateRules([base, { ...base, keyword: "SONG" }]).some((p) => p.includes("duplicate")));
    assert.ok(validateRules([{ ...base, dmText: " " }]).some((p) => p.includes("no DM text")));
    assert.ok(validateRules([{ ...base, dmText: "x".repeat(1001) }]).some((p) => p.includes("1000")));
    assert.ok(validateRules([{ ...base, keyword: " " }]).some((p) => p.includes("empty")));
  });
});

describe("the bot's own DM can't trigger it", () => {
  // The DONTSTOP reply's link contains "dontstop", so this has to hold.
  it("ignores the echo of our own message", () => {
    const events = parseWebhook(
      {
        object: "instagram",
        entry: [
          {
            id: ACCOUNT,
            messaging: [
              {
                sender: { id: ACCOUNT },
                recipient: { id: "123" },
                timestamp: 1,
                message: { mid: "m1", text: KEYWORDS[0].dmText, is_echo: true },
              },
            ],
          },
        ],
      },
      ACCOUNT,
    );
    assert.deepEqual(events.map((e) => e.kind), ["ignored"]);
  });

  it("ignores our own comment replies", () => {
    const events = parseWebhook(
      {
        object: "instagram",
        entry: [
          {
            id: ACCOUNT,
            changes: [
              {
                field: "comments",
                value: { id: "c1", text: "DONTSTOP sent 💜", from: { id: ACCOUNT, username: "wompbass" } },
              },
            ],
          },
        ],
      },
      ACCOUNT,
    );
    assert.deepEqual(events.map((e) => e.kind), ["ignored"]);
  });
});
