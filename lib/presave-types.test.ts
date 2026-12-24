import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  libraryOutcome,
  parseCampaign,
  parseSpotifyAlbumId,
  tokenOutcome,
} from "./presave-types.ts";

const ID = "2aNof8rBvJ1zQSvNAlVlDf";
const now = new Date("2026-12-24T12:00:00Z");
const base = { title: "next one", releaseDate: "2027-02-05", status: "live" };

describe("parseSpotifyAlbumId", () => {
  it("accepts links, localized links, URIs and bare IDs", () => {
    for (const input of [
      `https://open.spotify.com/album/${ID}?si=x`,
      `https://open.spotify.com/intl-de/album/${ID}`,
      `spotify:album:${ID}`,
      ` ${ID} `,
    ]) {
      assert.equal(parseSpotifyAlbumId(input), ID);
    }
  });

  it("rejects tracks, other hosts and wrong lengths", () => {
    for (const input of [
      `https://open.spotify.com/track/${ID}`,
      `https://evil.example/album/${ID}`,
      `https://open.spotify.com/album/${ID}x`,
      "abc",
    ]) {
      assert.equal(parseSpotifyAlbumId(input), null);
    }
  });
});

describe("parseCampaign", () => {
  it("normalizes optional fields", () => {
    const parsed = parseCampaign(
      { ...base, upc: "0 12345-678905", artworkUrl: "" },
      now,
    );
    assert.ok(parsed.ok);
    assert.equal(parsed.campaign.upc, "012345678905");
    assert.equal(parsed.campaign.artworkUrl, null);
  });

  it("won't go live further out than a Spotify sign-in lasts", () => {
    const far = { ...base, releaseDate: "2027-07-01" };
    assert.equal(parseCampaign(far, now).ok, false);
    assert.equal(parseCampaign({ ...far, status: "draft" }, now).ok, true);
  });

  it("rejects bad input", () => {
    for (const bad of [
      { ...base, title: " " },
      { ...base, releaseDate: "2027-02-30" },
      { ...base, artworkUrl: "javascript:alert(1)" },
      { ...base, upc: "123" },
      { ...base, spotifyAlbum: "https://open.spotify.com/track/x" },
    ]) {
      assert.equal(parseCampaign(bad, now).ok, false);
    }
  });
});

describe("outcomes", () => {
  it("drops only sign-ins that can never work again", () => {
    assert.equal(tokenOutcome(200, null), "ok");
    assert.equal(tokenOutcome(400, "invalid_grant"), "drop");
    assert.equal(tokenOutcome(400, "invalid_client"), "stop");
    assert.equal(tokenOutcome(429, null), "stop");
    assert.equal(tokenOutcome(503, null), "retry");
  });

  it("stops on rate limits and retries other save failures", () => {
    assert.equal(libraryOutcome(200), "done");
    assert.equal(libraryOutcome(429), "stop");
    assert.equal(libraryOutcome(403), "retry");
    assert.equal(libraryOutcome(500), "retry");
  });
});
