-- Instagram keyword bot, Phase 1: the bot's own access token.
--
-- See docs/instagram-keyword-bot-plan.md. This is a separate token from the
-- site's stats-panel token (Edge Config key `instagram_access_token`), minted
-- for the Music Ad Creator app with messaging and comment scopes.
--
-- Additive only: migrations run on every `npm run build`, so a failure here
-- would block site deploys.
--
-- One row, enforced by the check constraint. The token itself is sealed
-- (AES-256-GCM, lib/crypto-utils.ts) with IG_BOT_TOKEN_KEY, so a database
-- dump alone does not expose a usable credential.

create table if not exists ig_bot_token (
  id            smallint primary key default 1 check (id = 1),
  sealed_token  text        not null,
  ig_user_id    text        not null,
  username      text,
  expires_at    timestamptz,
  refreshed_at  timestamptz not null,
  updated_at    timestamptz not null default now()
);
