import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatAsOf, parseReportedStats } from "./spotify-reported-types.ts";

const now = new Date("2026-12-24T12:00:00Z");

describe("parseReportedStats", () => {
  it("accepts numbers with commas and optional streams", () => {
    assert.deepEqual(
      parseReportedStats(
        { monthlyListeners: "14,720", totalStreams: "", asOf: "2026-12-24" },
        now,
      ),
      {
        ok: true,
        stats: { monthlyListeners: 14720, totalStreams: null, asOf: "2026-12-24" },
      },
    );
  });

  it("rejects bad numbers, impossible dates and future dates", () => {
    const base = { monthlyListeners: "1", totalStreams: "2", asOf: "2026-12-24" };
    for (const bad of [
      { ...base, monthlyListeners: "15K" },
      { ...base, monthlyListeners: "" },
      { ...base, totalStreams: "-4" },
      { ...base, asOf: "2026-02-31" },
      { ...base, asOf: "2027-01-15" },
    ]) {
      assert.equal(parseReportedStats(bad, now).ok, false);
    }
  });
});

describe("formatAsOf", () => {
  it("does not shift the day by timezone", () => {
    assert.equal(formatAsOf("2026-12-01"), "Dec 1, 2026");
  });
});
