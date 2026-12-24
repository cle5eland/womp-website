-- Spotify numbers the official Web API doesn't return, typed in by an admin
-- from Spotify for Artists at /admin/spotify.
--
-- Additive only: migrations run on every `npm run build`, so a failure here
-- would block site deploys. One row, enforced by the check constraint.

create table if not exists spotify_reported_stats (
  id                 smallint primary key default 1 check (id = 1),
  monthly_listeners  bigint      not null check (monthly_listeners >= 0),
  total_streams      bigint      check (total_streams >= 0),
  as_of              date        not null,
  updated_at         timestamptz not null default now()
);
