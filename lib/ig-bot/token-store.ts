import "server-only";

import { seal, unseal } from "@/lib/crypto-utils";
import { requireDb } from "@/lib/db";

import { expiresAtFrom } from "./policy";

/**
 * The bot's long-lived Instagram token, in the single-row `ig_bot_token`
 * table (db/migrations/0004_ig_bot_token.sql).
 *
 * The website owns this token and is the only thing that refreshes it.
 * `reel_insights` keeps its own, separate token from its own OAuth grant.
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

/**
 * Returns the stored token, or `null` if none has been minted yet.
 * Throws if a token is stored but can't be decrypted, which means
 * the encryption key changed (IG_BOT_TOKEN_KEY or GATE_SESSION_SECRET): re-run /api/ig-bot/oauth/start.
 */
export async function readBotToken(tokenKey: string): Promise<BotToken | null> {
  const sql = requireDb();
  const rows = await sql<Row[]>`
    select sealed_token, ig_user_id, username, expires_at, refreshed_at
    from ig_bot_token
    where id = 1
  `;
  const row = rows[0];
  if (!row) return null;

  const opened = unseal<{ t: string }>(row.sealed_token, tokenKey, SEAL_PURPOSE);
  if (!opened || typeof opened.t !== "string") {
    throw new Error(
      "stored bot token can't be decrypted (did IG_BOT_TOKEN_KEY or GATE_SESSION_SECRET change?). Re-run /api/ig-bot/oauth/start.",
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

export async function saveBotToken(
  tokenKey: string,
  input: {
    accessToken: string;
    igUserId: string;
    username: string | null;
    expiresInSeconds: number | null;
    now: Date;
  },
): Promise<void> {
  const sql = requireDb();
  const sealed = seal({ t: input.accessToken }, tokenKey, SEAL_PURPOSE);
  const expiresAt = expiresAtFrom(input.expiresInSeconds, input.now);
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
