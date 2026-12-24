-- Spotify pre-saves: a fan connects Spotify before a release, and the release
-- is saved to their library when it comes out. See docs/spotify-presave.md.
--
-- Additive only: migrations run on every `npm run build`, so a failure here
-- would block site deploys.

create table if not exists presave_campaigns (
  id                uuid primary key default gen_random_uuid(),
  slug              text        not null unique,
  title             text        not null,
  artwork_url       text,
  -- The release goes out at midnight New York time on this date.
  release_date      date        not null,
  -- Either is enough; the UPC is looked up on release day.
  spotify_album_id  text,
  upc               text,
  status            text        not null default 'draft'
                      check (status in ('draft', 'live')),
  -- Set once when the release is overdue and still not found on Spotify.
  alerted_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- The Spotify account ID and sealed refresh token (AES-256-GCM,
-- lib/crypto-utils.ts) exist only while the save is pending. Both are wiped
-- when it finishes either way, which the second check enforces.
create table if not exists presaves (
  id                    uuid primary key default gen_random_uuid(),
  campaign_id           uuid        not null
                          references presave_campaigns (id) on delete cascade,
  spotify_account_id    text,
  sealed_refresh_token  text,
  status                text        not null default 'pending'
                          check (status in ('pending', 'saved', 'failed')),
  attempts              integer     not null default 0,
  last_error            text,
  -- Stops overlapping runs from working on the same row.
  locked_until          timestamptz,
  created_at            timestamptz not null default now(),
  finished_at           timestamptz,
  unique (campaign_id, spotify_account_id),
  check (
    (status = 'pending'
      and spotify_account_id is not null and sealed_refresh_token is not null)
    or (status <> 'pending'
      and spotify_account_id is null and sealed_refresh_token is null)
  )
);

create index if not exists presaves_pending_idx
  on presaves (campaign_id, attempts, created_at)
  where status = 'pending';
