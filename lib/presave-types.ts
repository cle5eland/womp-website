/** Client-safe types and rules for Spotify pre-saves. */

export type PresaveStatus = "draft" | "live";

export type PresaveCampaign = {
  id: string;
  slug: string;
  title: string;
  artworkUrl: string | null;
  /** `YYYY-MM-DD`; out at midnight New York time. */
  releaseDate: string;
  spotifyAlbumId: string | null;
  upc: string | null;
  status: PresaveStatus;
  /** Whether that midnight has passed. */
  released: boolean;
};

export type PresaveCounts = { pending: number; saved: number; failed: number };

/** Everything an admin can set except the slug, which the route checks. */
export type CampaignInput = {
  title: string;
  artworkUrl: string | null;
  releaseDate: string;
  spotifyAlbumId: string | null;
  upc: string | null;
  status: PresaveStatus;
};

/** Spotify refresh tokens last 180 days from sign-in, and can't be extended. */
export const SPOTIFY_GRANT_DAYS = 180;
/** Keeps a margin, so nobody's sign-in lapses just before release day. */
export const MAX_DAYS_AHEAD = 170;

/** Hourly runs, so about a day of retries before giving up on one fan. */
export const MAX_ATTEMPTS = 24;

const DAY_MS = 24 * 60 * 60 * 1000;

export function formatReleaseDate(ymd: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${ymd}T00:00:00Z`));
}

export function spotifyAlbumUrl(id: string): string {
  return `https://open.spotify.com/album/${id}`;
}

/** Accepts an album link (with or without a locale), an album URI or a bare ID. */
export function parseSpotifyAlbumId(input: string): string | null {
  const value = input.trim();
  const linked = value.match(
    /^(?:https:\/\/open\.spotify\.com\/(?:intl-[a-z-]+\/)?album\/|spotify:album:)([a-zA-Z0-9]{22})(?:[/?#]|$)/,
  );
  if (linked) return linked[1];
  return /^[a-zA-Z0-9]{22}$/.test(value) ? value : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseCampaign(
  body: Record<string, unknown>,
  now: Date,
): { ok: true; campaign: CampaignInput } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });

  const title = text(body.title);
  if (!title || title.length > 200) return fail("Enter the release title.");

  const releaseDate = text(body.releaseDate);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(releaseDate)
    ? new Date(`${releaseDate}T00:00:00Z`)
    : null;
  if (
    !date ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== releaseDate
  ) {
    return fail("Pick the release date.");
  }

  const status: PresaveStatus = body.status === "live" ? "live" : "draft";
  if (
    status === "live" &&
    date.getTime() - now.getTime() > MAX_DAYS_AHEAD * DAY_MS
  ) {
    return fail(
      `Spotify sign-ins expire after ${SPOTIFY_GRANT_DAYS} days, so a pre-save can go live at most ${MAX_DAYS_AHEAD} days before release.`,
    );
  }

  const artworkUrl = text(body.artworkUrl) || null;
  if (artworkUrl && !/^https:\/\/[^\s]+$/.test(artworkUrl)) {
    return fail("The artwork link must start with https://.");
  }

  const albumInput = text(body.spotifyAlbum);
  const spotifyAlbumId = albumInput ? parseSpotifyAlbumId(albumInput) : null;
  if (albumInput && !spotifyAlbumId) {
    return fail("Paste a Spotify album link, e.g. https://open.spotify.com/album/…");
  }

  const upc = text(body.upc).replace(/[\s-]/g, "") || null;
  if (upc && !/^\d{12,14}$/.test(upc)) {
    return fail("A UPC is 12 to 14 digits.");
  }

  return {
    ok: true,
    campaign: {
      title,
      artworkUrl,
      releaseDate,
      spotifyAlbumId,
      upc,
      status,
    },
  };
}

/**
 * What one response from Spotify means for one fan's pre-save.
 *   - done:  saved
 *   - drop:  can never work (they revoked access, or the sign-in expired)
 *   - retry: try this fan again next run
 *   - stop:  not about this fan (rate limit, our credentials): end the run
 */
export type SaveOutcome = "done" | "drop" | "retry" | "stop";

export function tokenOutcome(
  status: number,
  error: string | null,
): Exclude<SaveOutcome, "done"> | "ok" {
  if (status >= 200 && status < 300) return "ok";
  if (error === "invalid_grant") return "drop";
  if (status === 429 || error === "invalid_client" || status === 401) {
    return "stop";
  }
  return "retry";
}

export function libraryOutcome(status: number): SaveOutcome {
  if (status >= 200 && status < 300) return "done";
  return status === 429 ? "stop" : "retry";
}
