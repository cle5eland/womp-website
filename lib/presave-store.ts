import "server-only";

import { requireDb } from "@/lib/db";
import {
  type CampaignInput,
  type PresaveCampaign,
  type PresaveCounts,
  type PresaveStatus,
  MAX_ATTEMPTS,
  SPOTIFY_GRANT_DAYS,
} from "@/lib/presave-types";

/** Queries for `presave_campaigns` and `presaves` (0008_presaves.sql). */

type CampaignRow = {
  id: string;
  slug: string;
  title: string;
  artwork_url: string | null;
  release_date: string;
  spotify_album_id: string | null;
  upc: string | null;
  status: PresaveStatus;
  released: boolean;
};

function toCampaign(row: CampaignRow): PresaveCampaign {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    artworkUrl: row.artwork_url,
    releaseDate: row.release_date,
    spotifyAlbumId: row.spotify_album_id,
    upc: row.upc,
    status: row.status,
    released: row.released,
  };
}

function campaignColumns() {
  return requireDb()`
    c.id, c.slug, c.title, c.artwork_url,
    to_char(c.release_date, 'YYYY-MM-DD') as release_date,
    c.spotify_album_id, c.upc, c.status,
    (c.release_date::timestamp at time zone 'America/New_York') <= now()
      as released
  `;
}

export async function getLiveCampaign(
  slug: string,
): Promise<PresaveCampaign | null> {
  const rows = await requireDb()<CampaignRow[]>`
    select ${campaignColumns()} from presave_campaigns c
    where c.slug = ${slug} and c.status = 'live'
  `;
  return rows[0] ? toCampaign(rows[0]) : null;
}

export async function listCampaigns(): Promise<
  (PresaveCampaign & { counts: PresaveCounts })[]
> {
  const rows = await requireDb()<(CampaignRow & PresaveCounts)[]>`
    select ${campaignColumns()},
      count(*) filter (where p.status = 'pending')::int as pending,
      count(*) filter (where p.status = 'saved')::int as saved,
      count(*) filter (where p.status = 'failed')::int as failed
    from presave_campaigns c
    left join presaves p on p.campaign_id = c.id
    group by c.id
    order by c.release_date desc, c.created_at desc
  `;
  return rows.map((row) => ({
    ...toCampaign(row),
    counts: { pending: row.pending, saved: row.saved, failed: row.failed },
  }));
}

export async function isCampaignSlugTaken(
  slug: string,
  exceptId: string | null,
): Promise<boolean> {
  const rows = await requireDb()`
    select 1 from presave_campaigns
    where slug = ${slug} and id::text is distinct from ${exceptId}
  `;
  return rows.length > 0;
}

export async function createCampaign(
  input: CampaignInput & { slug: string },
): Promise<string> {
  const rows = await requireDb()<{ id: string }[]>`
    insert into presave_campaigns
      (slug, title, artwork_url, release_date, spotify_album_id, upc, status)
    values
      (${input.slug}, ${input.title}, ${input.artworkUrl}, ${input.releaseDate},
       ${input.spotifyAlbumId}, ${input.upc}, ${input.status})
    returning id
  `;
  return rows[0].id;
}

export async function updateCampaign(
  id: string,
  input: CampaignInput & { slug: string },
): Promise<boolean> {
  const rows = await requireDb()`
    update presave_campaigns set
      slug = ${input.slug},
      title = ${input.title},
      artwork_url = ${input.artworkUrl},
      release_date = ${input.releaseDate},
      spotify_album_id = ${input.spotifyAlbumId},
      upc = ${input.upc},
      status = ${input.status},
      alerted_at = null,
      updated_at = now()
    where id::text = ${id}
    returning id
  `;
  return rows.length > 0;
}

/** Deletes a campaign and, through the foreign key, every sign-in it holds. */
export async function deleteCampaign(id: string): Promise<boolean> {
  const rows = await requireDb()`
    delete from presave_campaigns where id::text = ${id} returning id
  `;
  return rows.length > 0;
}

/** Records a fan's sign-in. Signing in again replaces the earlier one. */
export async function savePresave(input: {
  campaignId: string;
  accountId: string;
  sealedToken: string;
}): Promise<string> {
  const rows = await requireDb()<{ id: string }[]>`
    insert into presaves (campaign_id, spotify_account_id, sealed_refresh_token)
    values (${input.campaignId}, ${input.accountId}, ${input.sealedToken})
    on conflict (campaign_id, spotify_account_id) do update set
      sealed_refresh_token = excluded.sealed_refresh_token,
      attempts = 0,
      last_error = null,
      created_at = now()
    returning id
  `;
  return rows[0].id;
}

export async function getPresaveStatus(
  id: string,
  campaignId: string,
): Promise<"pending" | "saved" | "failed" | null> {
  const rows = await requireDb()<{ status: "pending" | "saved" | "failed" }[]>`
    select status from presaves
    where id::text = ${id} and campaign_id = ${campaignId}
  `;
  return rows[0]?.status ?? null;
}

/** Cancelling deletes the row, sign-in included. */
export async function deletePresave(id: string): Promise<void> {
  await requireDb()`delete from presaves where id::text = ${id}`;
}

// ---------- Release day ----------

export type DueCampaign = PresaveCampaign & { overdueUnalerted: boolean };

export async function listDueCampaigns(): Promise<DueCampaign[]> {
  const rows = await requireDb()<
    (CampaignRow & { overdue_unalerted: boolean })[]
  >`
    select ${campaignColumns()},
      c.alerted_at is null and
        (c.release_date::timestamp at time zone 'America/New_York')
          <= now() - interval '2 hours' as overdue_unalerted
    from presave_campaigns c
    where c.status = 'live'
      and (c.release_date::timestamp at time zone 'America/New_York') <= now()
      and exists (
        select 1 from presaves p
        where p.campaign_id = c.id and p.status = 'pending'
      )
    order by c.release_date
  `;
  return rows.map((row) => ({
    ...toCampaign(row),
    overdueUnalerted: row.overdue_unalerted,
  }));
}

export async function setCampaignAlbum(id: string, albumId: string) {
  await requireDb()`
    update presave_campaigns
    set spotify_album_id = ${albumId}, updated_at = now()
    where id = ${id}
  `;
}

export async function markCampaignAlerted(id: string) {
  await requireDb()`
    update presave_campaigns set alerted_at = now() where id = ${id}
  `;
}

export type ClaimedPresave = { id: string; sealedToken: string };

/**
 * Takes the next few pending rows. The lock outlives any run, so a row is
 * tried at most once per run and never by two runs at the same time.
 */
export async function claimPresaves(
  campaignId: string,
  limit: number,
): Promise<ClaimedPresave[]> {
  const rows = await requireDb()<{ id: string; sealed_refresh_token: string }[]>`
    update presaves set locked_until = now() + interval '10 minutes'
    where id in (
      select id from presaves
      where campaign_id = ${campaignId} and status = 'pending'
        and (locked_until is null or locked_until < now())
      order by attempts, created_at
      limit ${limit}
      for update skip locked
    )
    returning id, sealed_refresh_token
  `;
  return rows.map((row) => ({
    id: row.id,
    sealedToken: row.sealed_refresh_token,
  }));
}

export async function storeRotatedToken(id: string, sealedToken: string) {
  await requireDb()`
    update presaves set sealed_refresh_token = ${sealedToken}
    where id = ${id} and status = 'pending'
  `;
}

export async function finishPresave(
  id: string,
  status: "saved" | "failed",
  error: string | null,
) {
  await requireDb()`
    update presaves set
      status = ${status}, last_error = ${error}, finished_at = now(),
      spotify_account_id = null, sealed_refresh_token = null,
      locked_until = null
    where id = ${id}
  `;
}

/** Counts a failed try, and gives up (wiping the sign-in) after the last one. */
export async function retryPresaveLater(id: string, error: string) {
  await requireDb()`
    update presaves set
      attempts = attempts + 1,
      last_error = ${error},
      status = case when attempts + 1 >= ${MAX_ATTEMPTS} then 'failed' else status end,
      finished_at = case when attempts + 1 >= ${MAX_ATTEMPTS} then now() end,
      spotify_account_id =
        case when attempts + 1 >= ${MAX_ATTEMPTS} then null else spotify_account_id end,
      sealed_refresh_token =
        case when attempts + 1 >= ${MAX_ATTEMPTS} then null else sealed_refresh_token end
    where id = ${id} and status = 'pending'
  `;
}

/** Hands a row back untouched when a run stops early. */
export async function releasePresave(id: string) {
  await requireDb()`update presaves set locked_until = null where id = ${id}`;
}

/** Wipes sign-ins that Spotify has already expired. */
export async function expireOldPresaves(): Promise<number> {
  const rows = await requireDb()`
    update presaves set
      status = 'failed', last_error = 'sign-in expired', finished_at = now(),
      spotify_account_id = null, sealed_refresh_token = null
    where status = 'pending'
      and created_at < now() - make_interval(days => ${SPOTIFY_GRANT_DAYS})
    returning id
  `;
  return rows.length;
}
