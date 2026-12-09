-- Instagram keyword bot: the token from Meta's "Unified login" setup.
--
-- See docs/instagram-keyword-bot-plan.md ("Switching to Unified login").
-- Unified login issues a Business Integration System User token from Facebook
-- Login for Business, separate from the Instagram Login token in
-- ig_bot_token. Both are kept during the switch so IG_BOT_LOGIN can flip
-- between them (and back) without minting again.
--
-- Additive only: migrations run on every `npm run build`, so a failure here
-- would block site deploys.
--
-- One row, enforced by the check constraint. The token is sealed
-- (AES-256-GCM, lib/crypto-utils.ts) the same way as ig_bot_token's.
-- expires_at is null when the login configuration's token never expires.

create table if not exists ig_bot_unified_token (
  id            smallint primary key default 1 check (id = 1),
  sealed_token  text        not null,
  ig_user_id    text        not null,
  username      text,
  expires_at    timestamptz,
  refreshed_at  timestamptz not null,
  updated_at    timestamptz not null default now()
);
