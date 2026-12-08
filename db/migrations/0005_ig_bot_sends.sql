-- Instagram keyword bot, Phase 3: one row per keyword message the bot acted on.
--
-- See docs/instagram-keyword-bot-plan.md. Additive only: migrations run on
-- every `npm run build`, so a failure here would block site deploys.
--
-- Only DMs and comments that matched a keyword get a row; nothing else is
-- stored, and message text never is. Rows older than 8 days are deleted by
-- the daily cron (/api/ig-bot/cron/daily).
--
-- event_key is unique ("dm:<mid>" or "comment:<comment id>"), so a webhook
-- Meta delivers twice is acted on once. The row is written before the send
-- and never retried: a send whose outcome is unclear is marked "unknown".
--
-- status:
--   sending    claimed, send in progress
--   sent       Meta accepted the DM
--   failed     Meta refused it (error_code says why)
--   unknown    timed out or the network failed; may or may not have arrived
--   throttled  same person + keyword + channel was answered recently; skipped
--   dry-run    IG_BOT_DRY_RUN was on; nothing sent
-- public_reply_status (comments only): null (none attempted), sent, failed, unknown

create table if not exists ig_bot_sends (
  id                   bigserial   primary key,
  event_key            text        not null unique,
  channel              text        not null check (channel in ('dm', 'comment')),
  sender_id            text        not null,
  keyword              text        not null,
  status               text        not null,
  error_code           integer,
  public_reply_status  text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index if not exists ig_bot_sends_throttle_idx
  on ig_bot_sends (sender_id, keyword, channel, created_at desc);
