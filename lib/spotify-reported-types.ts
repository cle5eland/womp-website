/** Client-safe types and parsing for the hand-entered Spotify stats. */

export type SpotifyReportedStats = {
  monthlyListeners: number;
  totalStreams: number | null;
  /** `YYYY-MM-DD`: the day the numbers were read in Spotify for Artists. */
  asOf: string;
  asOfLabel: string;
};

export type ReportedStatsInput = Pick<
  SpotifyReportedStats,
  "monthlyListeners" | "totalStreams" | "asOf"
>;

/** "14,720" → 14720. Null for anything that isn't a whole number. */
export function parseCount(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const digits = String(value).trim().replace(/,/g, "");
  if (!/^\d{1,12}$/.test(digits)) return null;
  return Number(digits);
}

export function formatAsOf(ymd: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ymd}T00:00:00Z`));
}

/** `today` is `YYYY-MM-DD`; one day of slack covers admins ahead of UTC. */
export function parseReportedStats(
  body: Record<string, unknown>,
  now: Date,
): { ok: true; stats: ReportedStatsInput } | { ok: false; error: string } {
  const monthlyListeners = parseCount(body.monthlyListeners);
  if (monthlyListeners === null) {
    return { ok: false, error: "Enter monthly listeners as a whole number." };
  }

  const streamsBlank =
    body.totalStreams === undefined ||
    body.totalStreams === null ||
    String(body.totalStreams).trim() === "";
  const totalStreams = streamsBlank ? null : parseCount(body.totalStreams);
  if (!streamsBlank && totalStreams === null) {
    return { ok: false, error: "Enter streams as a whole number, or leave it blank." };
  }

  const asOf = typeof body.asOf === "string" ? body.asOf.trim() : "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(asOf)
    ? new Date(`${asOf}T00:00:00Z`)
    : null;
  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== asOf
  ) {
    return { ok: false, error: "Pick the date you read these numbers." };
  }
  if (date.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
    return { ok: false, error: "The date can't be in the future." };
  }

  return { ok: true, stats: { monthlyListeners, totalStreams, asOf } };
}
