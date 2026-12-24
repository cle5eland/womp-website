import "server-only";

/**
 * Spotify integration, official Web API only (Client Credentials flow). Needs
 * SPOTIFY_CLIENT_ID + SPOTIFY_CLIENT_SECRET.
 *
 * Do not add calls to Spotify's internal endpoints or read tokens out of its
 * web or embed pages: Spotify's Developer Terms prohibit scraping. The Web API
 * has no monthly listeners or play counts, so those are typed in from Spotify
 * for Artists at /admin/spotify (`lib/spotify-reported-stats.ts`).
 *
 * Everything runs server-side and is wrapped with `unstable_cache` so the
 * landing page doesn't refetch on every request.
 */

import { unstable_cache } from "next/cache";

import { DEFAULT_SPOTIFY_ARTIST_ID, parseSpotifyArtistId } from "@/lib/spotify-gate";

const DEFAULT_ARTIST_ID = DEFAULT_SPOTIFY_ARTIST_ID;

/** Tests point these at a stand-in server; production always uses Spotify. */
const isProduction = process.env.NODE_ENV === "production";
const SPOTIFY_API =
  (!isProduction && process.env.SPOTIFY_TEST_API_BASE) ||
  "https://api.spotify.com/v1";
const SPOTIFY_TOKEN_URL = `${
  (!isProduction && process.env.SPOTIFY_TEST_ACCOUNTS_BASE) ||
  "https://accounts.spotify.com"
}/api/token`;
export const SPOTIFY_ARTIST_ID =
  process.env.SPOTIFY_ARTIST_ID || DEFAULT_ARTIST_ID;

export const SPOTIFY_ARTIST_URL = `https://open.spotify.com/artist/${SPOTIFY_ARTIST_ID}`;

export const SPOTIFY_ARTIST_EMBED_SRC = `https://open.spotify.com/embed/artist/${SPOTIFY_ARTIST_ID}?utm_source=generator&theme=0`;

// ---------- types exposed to UI components ----------

export type SpotifyImage = { url: string; width: number; height: number };

export type SpotifyArtist = {
  id: string;
  name: string;
  url: string;
  followers: number;
  genres: string[];
  popularity: number;
  image: SpotifyImage | null;
};

export type SpotifyTopTrack = {
  id: string;
  name: string;
  url: string;
  durationMs: number;
  previewUrl: string | null;
  explicit: boolean;
  album: {
    name: string;
    image: string | null;
    releaseDate: string;
  };
};

export type SpotifyStatsBundle = {
  /**
   * Followers count from the Web API, or `null` when it was unreachable or
   * didn't include one. UI renders `null` as "—" rather than a misleading "0".
   */
  followers: number | null;
};

export type SpotifyArtistData = {
  artist: SpotifyArtist;
  topTracks: SpotifyTopTrack[];
  stats: SpotifyStatsBundle;
  /** ISO timestamp (UTC). Use a fixed formatter on the client. */
  fetchedAt: string;
  /** Pre-formatted UTC string safe to render in SSR + hydration. */
  fetchedAtLabel: string;
};

// ---------- App (server) token caching ----------

let appTokenCache: { token: string; expiresAt: number } | null = null;

async function getAppToken(): Promise<string> {
  const now = Date.now();
  if (appTokenCache && appTokenCache.expiresAt > now + 30_000) {
    return appTokenCache.token;
  }
  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      "Spotify credentials missing: set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET",
    );
  }
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch(SPOTIFY_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(
      `Spotify token request failed: ${res.status} ${await res.text()}`,
    );
  }
  const json = (await res.json()) as { access_token: string; expires_in: number };
  appTokenCache = {
    token: json.access_token,
    expiresAt: now + (json.expires_in - 30) * 1000,
  };
  return json.access_token;
}

async function spotifyFetch<T>(
  path: string,
  { fresh = false }: { fresh?: boolean } = {},
): Promise<T> {
  const token = await getAppToken();
  const sep = path.includes("?") ? "&" : "?";
  const url = `${SPOTIFY_API}${path}${sep}market=US`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    ...(fresh ? { cache: "no-store" } : { next: { revalidate: 3600 } }),
  });
  if (!res.ok) {
    throw new Error(`Spotify ${path} failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as T;
}

/** Best-effort name lookup for an admin-pasted artist id. Null if unconfigured. */
export async function lookupSpotifyArtistName(
  id: string,
): Promise<string | null> {
  try {
    const artist = await spotifyFetch<{ name?: string }>(`/artists/${id}`);
    return typeof artist.name === "string" && artist.name.length > 0
      ? artist.name
      : null;
  } catch {
    return null;
  }
}

type RawAlbum = { id?: string; artists?: { id?: string }[] };

/**
 * The Spotify album for a release that should be out, or `null` if Spotify
 * doesn't have it yet. Only accepts an album by the site's own artist, so a
 * mistyped link or UPC can't put someone else's release in fans' libraries.
 */
export async function findReleasedAlbum(release: {
  spotifyAlbumId: string | null;
  upc: string | null;
}): Promise<string | null> {
  const isOurs = (album: RawAlbum | undefined) =>
    Boolean(album?.artists?.some((artist) => artist.id === SPOTIFY_ARTIST_ID));
  try {
    if (release.spotifyAlbumId) {
      const album = await spotifyFetch<RawAlbum>(
        `/albums/${release.spotifyAlbumId}`,
        { fresh: true },
      );
      return isOurs(album) ? release.spotifyAlbumId : null;
    }
    if (release.upc) {
      const found = await spotifyFetch<{ albums?: { items?: RawAlbum[] } }>(
        `/search?type=album&limit=5&q=${encodeURIComponent(`upc:${release.upc}`)}`,
        { fresh: true },
      );
      return found.albums?.items?.find(isOurs)?.id ?? null;
    }
  } catch (err) {
    console.warn("[spotify] album lookup failed:", (err as Error).message);
  }
  return null;
}

export async function resolveAdminSpotifyArtist(input: string): Promise<
  | { empty: true }
  | { error: string }
  | { id: string; name: string | null }
> {
  const parsed = parseSpotifyArtistId(input);
  if ("empty" in parsed || "error" in parsed) return parsed;
  const name = await lookupSpotifyArtistName(parsed.id);
  return { id: parsed.id, name };
}

// ---------- Top-level: aggregated artist data ----------

type RawSpotifyArtistResponse = {
  id: string;
  name: string;
  followers?: { total?: number };
  genres?: string[];
  popularity?: number;
  images: SpotifyImage[];
  external_urls: { spotify: string };
};

type RawSpotifyTopTracksResponse = {
  tracks: Array<{
    id: string;
    name: string;
    explicit: boolean;
    duration_ms: number;
    preview_url: string | null;
    external_urls: { spotify: string };
    album: {
      name: string;
      release_date: string;
      images: SpotifyImage[];
    };
  }>;
};

async function fetchArtistDataInner(
  artistId: string,
): Promise<SpotifyArtistData> {
  // Settled separately: Spotify limits top tracks for some apps, and that
  // shouldn't take the artist profile down with it.
  const [artistResult, tracksResult] = await Promise.allSettled([
    spotifyFetch<RawSpotifyArtistResponse>(`/artists/${artistId}`),
    spotifyFetch<RawSpotifyTopTracksResponse>(
      `/artists/${artistId}/top-tracks`,
    ),
  ]);
  for (const result of [artistResult, tracksResult]) {
    if (result.status === "rejected") {
      console.warn("[spotify] API failed:", (result.reason as Error).message);
    }
  }
  if (artistResult.status === "rejected") throw artistResult.reason;

  const a = artistResult.value;
  const artist: SpotifyArtist = {
    id: a.id,
    name: a.name,
    url: a.external_urls?.spotify ?? `https://open.spotify.com/artist/${a.id}`,
    followers: a.followers?.total ?? 0,
    genres: a.genres ?? [],
    popularity: a.popularity ?? 0,
    image: a.images?.[0] ?? null,
  };
  const topTracks: SpotifyTopTrack[] =
    tracksResult.status === "fulfilled"
      ? (tracksResult.value.tracks ?? []).map((track) => ({
          id: track.id,
          name: track.name,
          url:
            track.external_urls?.spotify ??
            `https://open.spotify.com/track/${track.id}`,
          durationMs: track.duration_ms,
          previewUrl: track.preview_url,
          explicit: track.explicit,
          album: {
            name: track.album?.name ?? "",
            image: track.album?.images?.[0]?.url ?? null,
            releaseDate: track.album?.release_date ?? "",
          },
        }))
      : [];

  const now = new Date();
  const fetchedAtLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(now);

  return {
    artist,
    topTracks,
    stats: { followers: a.followers?.total ?? null },
    fetchedAt: now.toISOString(),
    fetchedAtLabel,
  };
}

/** Cached, server-side aggregated fetch. Revalidates hourly. */
export const getSpotifyArtistData = unstable_cache(
  async (artistId: string) => fetchArtistDataInner(artistId),
  ["spotify-artist-data-v2"],
  { revalidate: 3600, tags: ["spotify"] },
);

/** Safe wrapper: never throws — returns `null` on hard failure. */
export async function getSpotifyArtistDataSafe(
  artistId: string = SPOTIFY_ARTIST_ID,
): Promise<SpotifyArtistData | null> {
  if (!process.env.SPOTIFY_CLIENT_ID?.trim() || !process.env.SPOTIFY_CLIENT_SECRET?.trim()) {
    console.warn(
      "[spotify] SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET not set — add them in Vercel Project Settings → Environment Variables (and locally in `.env.local`). See `.env.example`.",
    );
    return null;
  }
  try {
    return await getSpotifyArtistData(artistId);
  } catch (err) {
    console.warn("[spotify] getSpotifyArtistData failed:", (err as Error).message);
    return null;
  }
}
