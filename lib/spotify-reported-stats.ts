import "server-only";

import { unstable_cache } from "next/cache";

import { getDb, requireDb } from "@/lib/db";
import {
  type ReportedStatsInput,
  type SpotifyReportedStats,
  formatAsOf,
} from "@/lib/spotify-reported-types";

/**
 * Monthly listeners and all-time streams, typed in by an admin from Spotify
 * for Artists. The official Web API returns neither, and reading them from
 * Spotify's internal API is scraping (see `lib/spotify.ts`).
 */

export const SPOTIFY_REPORTED_TAG = "spotify-reported";

type Row = {
  monthly_listeners: string;
  total_streams: string | null;
  as_of: string;
};

export async function readSpotifyReportedStats(): Promise<SpotifyReportedStats | null> {
  const sql = getDb();
  if (!sql) return null;
  const rows = await sql<Row[]>`
    select
      monthly_listeners::text as monthly_listeners,
      total_streams::text as total_streams,
      to_char(as_of, 'YYYY-MM-DD') as as_of
    from spotify_reported_stats
    where id = 1
  `;
  const row = rows[0];
  if (!row) return null;
  return {
    monthlyListeners: Number(row.monthly_listeners),
    totalStreams: row.total_streams === null ? null : Number(row.total_streams),
    asOf: row.as_of,
    asOfLabel: formatAsOf(row.as_of),
  };
}

export async function saveSpotifyReportedStats(
  stats: ReportedStatsInput,
): Promise<void> {
  const sql = requireDb();
  await sql`
    insert into spotify_reported_stats
      (id, monthly_listeners, total_streams, as_of, updated_at)
    values
      (1, ${stats.monthlyListeners}, ${stats.totalStreams}, ${stats.asOf}, now())
    on conflict (id) do update set
      monthly_listeners = excluded.monthly_listeners,
      total_streams     = excluded.total_streams,
      as_of             = excluded.as_of,
      updated_at        = now()
  `;
}

const cachedRead = unstable_cache(
  readSpotifyReportedStats,
  ["spotify-reported-stats"],
  { revalidate: 3600, tags: [SPOTIFY_REPORTED_TAG] },
);

/** For public pages: never throws, `null` hides the tiles. */
export async function getSpotifyReportedStatsSafe(): Promise<SpotifyReportedStats | null> {
  try {
    return await cachedRead();
  } catch (err) {
    console.warn("[spotify] reported stats unavailable:", (err as Error).message);
    return null;
  }
}
