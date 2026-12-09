import "server-only";

import { seal, unseal } from "@/lib/crypto-utils";
import { requireDb } from "@/lib/db";

import { expiresAtFrom } from "./policy";
import type { BotLogin, BotSettings } from "./settings";

/**
 * The bot's stored tokens, one single-row table per Meta login setup:
 *   - "instagram": `ig_bot_token` (db/migrations/0004_ig_bot_token.sql), a
 *     ~60-day Instagram Login token the daily cron refreshes.
 *   - "unified": `ig_bot_unified_token` (0006_ig_bot_unified_token.sql), a
 *     Business Integration System User token from Unified login.
 *
 * Both are sealed with the same key. The website owns them; `reel_insights`
 * keeps its own, separate token from its own OAuth grant.
 */

const SEAL_PURPOSE = "ig-bot-access-token";

export type BotToken = {
  accessToken: string;
  igUserId: string;
  username: string | null;
  expiresAt: Date | null;
  refreshedAt: Date;
};

type Row = {
  sealed_token: string;
  ig_user_id: string;
  username: string | null;
  expires_at: Date | null;
  refreshed_at: Date;
};

const START_URL: Record<BotLogin, string> = {
  instagram: "/api/ig-bot/oauth/start",
  unified: "/api/ig-bot/oauth/unified/start",
};

/** Where to mint (or re-mint) the token for a login setup. */
export function mintUrlFor(login: BotLogin): string {
  return START_URL[login];
}

async function selectRow(login: BotLogin): Promise<Row | undefined> {
  const sql = requireDb();
  const rows =
    login === "unified"
      ? await sql<Row[]>`
          select sealed_token, ig_user_id, username, expires_at, refreshed_at
          from ig_bot_unified_token
          where id = 1
        `
      : await sql<Row[]>`
          select sealed_token, ig_user_id, username, expires_at, refreshed_at
          from ig_bot_token
          where id = 1
        `;
  return rows[0];
}

/**
 * Returns the stored token for a login setup (default: Instagram Login), or
 * `null` if none has been minted yet. Throws if a token is stored but can't be
 * decrypted, which means the encryption key changed (IG_BOT_TOKEN_KEY or
 * GATE_SESSION_SECRET): mint it again.
 */
export async function readBotToken(
  tokenKey: string,
  login: BotLogin = "instagram",
): Promise<BotToken | null> {
  const row = await selectRow(login);
  if (!row) return null;

  const opened = unseal<{ t: string }>(row.sealed_token, tokenKey, SEAL_PURPOSE);
  if (!opened || typeof opened.t !== "string") {
    throw new Error(
      `stored ${login} bot token can't be decrypted (did IG_BOT_TOKEN_KEY or GATE_SESSION_SECRET change?). Re-run ${mintUrlFor(login)}.`,
    );
  }
  return {
    accessToken: opened.t,
    igUserId: row.ig_user_id,
    username: row.username,
    expiresAt: row.expires_at,
    refreshedAt: row.refreshed_at,
  };
}

/** The token of the setup IG_BOT_LOGIN selects. */
export function readActiveToken(settings: BotSettings): Promise<BotToken | null> {
  return readBotToken(settings.tokenKey, settings.login);
}

export async function saveBotToken(
  tokenKey: string,
  input: {
    accessToken: string;
    igUserId: string;
    username: string | null;
    expiresInSeconds: number | null;
    now: Date;
  },
  login: BotLogin = "instagram",
): Promise<void> {
  const sql = requireDb();
  const sealed = seal({ t: input.accessToken }, tokenKey, SEAL_PURPOSE);
  const expiresAt = expiresAtFrom(input.expiresInSeconds, input.now);
  if (login === "unified") {
    await sql`
      insert into ig_bot_unified_token
        (id, sealed_token, ig_user_id, username, expires_at, refreshed_at, updated_at)
      values
        (1, ${sealed}, ${input.igUserId}, ${input.username}, ${expiresAt}, ${input.now}, now())
      on conflict (id) do update set
        sealed_token = excluded.sealed_token,
        ig_user_id   = excluded.ig_user_id,
        username     = excluded.username,
        expires_at   = excluded.expires_at,
        refreshed_at = excluded.refreshed_at,
        updated_at   = now()
    `;
    return;
  }
  await sql`
    insert into ig_bot_token
      (id, sealed_token, ig_user_id, username, expires_at, refreshed_at, updated_at)
    values
      (1, ${sealed}, ${input.igUserId}, ${input.username}, ${expiresAt}, ${input.now}, now())
    on conflict (id) do update set
      sealed_token = excluded.sealed_token,
      ig_user_id   = excluded.ig_user_id,
      username     = excluded.username,
      expires_at   = excluded.expires_at,
      refreshed_at = excluded.refreshed_at,
      updated_at   = now()
  `;
}
