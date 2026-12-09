import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  IG_BOT_SCOPES,
  buildAuthorizeUrl,
  buildUnifiedAuthorizeUrl,
  daysUntil,
  expiresAtFrom,
  formatGraphCode,
  redactSecrets,
  shouldRefresh,
} from "./policy.ts";

const HOUR = 3_600_000;

describe("shouldRefresh", () => {
  const now = new Date("2026-12-08T12:00:00Z");

  it("waits until the token is 24 hours old", () => {
    assert.equal(shouldRefresh(new Date(now.getTime() - 23 * HOUR), now), false);
  });

  it("refreshes once 24 hours have passed", () => {
    assert.equal(shouldRefresh(new Date(now.getTime() - 24 * HOUR), now), true);
    assert.equal(shouldRefresh(new Date(now.getTime() - 30 * 24 * HOUR), now), true);
  });
});

describe("expiry", () => {
  const now = new Date("2026-12-08T00:00:00Z");

  it("turns expires_in into a date", () => {
    assert.equal(
      expiresAtFrom(5_184_000, now)?.toISOString(),
      "2027-02-06T00:00:00.000Z",
    );
    assert.equal(expiresAtFrom(null, now), null);
    assert.equal(expiresAtFrom(Number.NaN, now), null);
  });

  it("counts whole days left, negative once expired", () => {
    assert.equal(daysUntil(new Date("2026-12-22T06:00:00Z"), now), 14);
    assert.equal(daysUntil(new Date("2026-12-07T00:00:00Z"), now), -1);
    assert.equal(daysUntil(null, now), null);
  });
});

describe("redactSecrets", () => {
  it("removes every occurrence of each secret", () => {
    const token = "IGAAtokenvalue123456";
    assert.equal(
      redactSecrets(`bad token ${token}, retry ${token}`, [token, null]),
      "bad token [redacted], retry [redacted]",
    );
  });

  it("ignores empty and very short values", () => {
    assert.equal(redactSecrets("code 190", ["", undefined, "190"]), "code 190");
  });
});

describe("buildAuthorizeUrl", () => {
  it("asks for exactly the bot's scopes", () => {
    const url = new URL(
      buildAuthorizeUrl({
        appId: "990108593430393",
        redirectUri: "https://www.djwomp.com/api/ig-bot/oauth/callback",
        state: "abc",
      }),
    );
    assert.equal(url.origin + url.pathname, "https://www.instagram.com/oauth/authorize");
    assert.equal(url.searchParams.get("client_id"), "990108593430393");
    assert.equal(
      url.searchParams.get("redirect_uri"),
      "https://www.djwomp.com/api/ig-bot/oauth/callback",
    );
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("state"), "abc");
    assert.deepEqual(url.searchParams.get("scope")?.split(","), [...IG_BOT_SCOPES]);
    assert.ok(!IG_BOT_SCOPES.includes("instagram_business_content_publish" as never));
  });
});

describe("buildUnifiedAuthorizeUrl", () => {
  it("uses config_id instead of scope", () => {
    const url = new URL(
      buildUnifiedAuthorizeUrl({
        metaAppId: "613955237848177",
        configId: "cfg1",
        redirectUri: "https://www.djwomp.com/api/ig-bot/oauth/unified/callback",
        state: "abc",
      }),
    );
    assert.equal(url.origin + url.pathname, "https://www.facebook.com/dialog/oauth");
    assert.equal(url.searchParams.get("client_id"), "613955237848177");
    assert.equal(url.searchParams.get("config_id"), "cfg1");
    assert.equal(url.searchParams.get("response_type"), "code");
    assert.equal(url.searchParams.get("state"), "abc");
    assert.equal(url.searchParams.get("scope"), null);
  });
});

describe("formatGraphCode", () => {
  it("joins code and subcode", () => {
    assert.equal(formatGraphCode(100, 2534037), "100/2534037");
  });

  it("shows the code alone when there's no subcode", () => {
    assert.equal(formatGraphCode(190, null), "190");
  });

  it("shows a dash when there's no code", () => {
    assert.equal(formatGraphCode(null, null), "-");
    assert.equal(formatGraphCode(null, 2534037), "-");
  });
});
