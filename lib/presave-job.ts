import "server-only";

import { findReleasedAlbum } from "@/lib/spotify";
import {
  type ClaimedPresave,
  claimPresaves,
  expireOldPresaves,
  finishPresave,
  listDueCampaigns,
  markCampaignAlerted,
  releasePresave,
  retryPresaveLater,
  setCampaignAlbum,
  storeRotatedToken,
} from "@/lib/presave-store";
import {
  type PresaveConfig,
  getPresaveConfig,
  openRefreshToken,
  refreshFanToken,
  saveAlbumForFan,
  sealRefreshToken,
} from "@/lib/spotify-user-auth";

/**
 * Release-day job: saves each released campaign's album for everyone who
 * pre-saved it, then wipes their sign-in. Safe to run again at any time.
 */

const BATCH = 5;
const TIME_BUDGET_MS = 240_000;

export type PresaveRunResult = {
  saved: number;
  dropped: number;
  retrying: number;
  /** Released, but the album isn't on Spotify yet or its link is missing. */
  waitingFor: string[];
  stopped: string | null;
};

async function sendAlert(message: string) {
  const text = `[presave] ${message}`;
  console.error(text);
  const webhook = process.env.DISCORD_ALERT_WEBHOOK_URL;
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: text.slice(0, 1900) }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.warn(`[presave] Discord alert failed: ${(err as Error).name}`);
  }
}

/** Keeps one fan's unexpected error from cutting off the others in flight. */
async function saveOne(
  presave: ClaimedPresave,
  albumId: string,
  config: PresaveConfig,
): ReturnType<typeof trySaveOne> {
  try {
    return await trySaveOne(presave, albumId, config);
  } catch (err) {
    // Most likely the database. The row stays locked for ten minutes and is
    // tried again after that; saving an album twice changes nothing.
    return { kind: "stop", error: `unexpected ${(err as Error).message}` };
  }
}

async function trySaveOne(
  presave: ClaimedPresave,
  albumId: string,
  config: PresaveConfig,
): Promise<{ kind: "saved" | "dropped" | "retrying" | "stop"; error?: string; rateLimited?: boolean }> {
  const refreshToken = openRefreshToken(presave.sealedToken, config);
  if (!refreshToken) {
    // A changed encryption key affects every row, so stop rather than fail all.
    await releasePresave(presave.id);
    return { kind: "stop", error: "stored sign-ins can't be decrypted" };
  }

  const token = await refreshFanToken(refreshToken, config);
  let outcome;
  let error: string | null;
  if (token.ok) {
    // Once Spotify issues a new refresh token the old one stops working, so
    // store it before anything else can fail.
    if (token.rotated && token.rotated !== refreshToken) {
      await storeRotatedToken(presave.id, sealRefreshToken(token.rotated, config));
    }
    ({ outcome, error } = await saveAlbumForFan(albumId, token.accessToken));
  } else {
    ({ outcome, error } = token);
  }

  switch (outcome) {
    case "done":
      await finishPresave(presave.id, "saved", null);
      return { kind: "saved" };
    case "drop":
      await finishPresave(presave.id, "failed", error);
      return { kind: "dropped" };
    case "stop":
      await releasePresave(presave.id);
      return {
        kind: "stop",
        error: error ?? "stopped",
        rateLimited: error?.includes("HTTP 429"),
      };
    default:
      await retryPresaveLater(presave.id, error ?? "unknown");
      return { kind: "retrying" };
  }
}

export async function runPresaves(): Promise<PresaveRunResult> {
  const result: PresaveRunResult = {
    saved: 0,
    dropped: 0,
    retrying: 0,
    waitingFor: [],
    stopped: null,
  };
  const config = getPresaveConfig();
  if (!config) return { ...result, stopped: "Spotify is not configured" };

  let needsAttention = false;
  const deadline = Date.now() + TIME_BUDGET_MS;
  result.dropped += await expireOldPresaves();

  for (const campaign of await listDueCampaigns()) {
    const albumId = await findReleasedAlbum(campaign);
    if (!albumId) {
      result.waitingFor.push(campaign.title);
      if (campaign.overdueUnalerted) {
        await sendAlert(
          `"${campaign.title}" is out but its album wasn't found on Spotify, so nobody's pre-save has gone through. Check the album link at /admin/presaves.`,
        );
        await markCampaignAlerted(campaign.id);
      }
      continue;
    }
    if (albumId !== campaign.spotifyAlbumId) {
      await setCampaignAlbum(campaign.id, albumId);
    }

    while (!result.stopped) {
      if (Date.now() > deadline) {
        result.stopped = "out of time; the next run continues";
        break;
      }
      const batch = await claimPresaves(campaign.id, BATCH);
      if (batch.length === 0) break;
      for (const one of await Promise.all(
        batch.map((presave) => saveOne(presave, albumId, config)),
      )) {
        if (one.kind === "stop") {
          result.stopped = one.error ?? "stopped";
          needsAttention ||= !one.rateLimited;
        } else {
          result[one.kind] += 1;
        }
      }
    }
    if (result.stopped) break;
  }

  if (needsAttention) {
    await sendAlert(
      `The release-day run stopped early: ${result.stopped}. It tries again every hour.`,
    );
  }
  console.log(`[presave] run: ${JSON.stringify(result)}`);
  return result;
}
