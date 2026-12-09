import "server-only";

import { redactSecrets } from "./policy";

/**
 * Minimal Graph API client for the bot, for both Meta login setups:
 * Instagram Login (graph.instagram.com) and Unified login
 * (graph.facebook.com). Sends take the host of the active setup.
 *
 * Rules every call here follows:
 *   - Tokens go in the `Authorization: Bearer` header wherever Meta accepts
 *     it. The two token-exchange endpoints are documented with query
 *     parameters only; for those, the URL is never logged or put in an error.
 *   - Errors carry Meta's message, code and subcode with every secret involved
 *     redacted, never a URL or a raw response body.
 */

const GRAPH_HOST = "https://graph.instagram.com";
const FACEBOOK_GRAPH_HOST = "https://graph.facebook.com";
const TIMEOUT_MS = 10_000;

/** API host for each login setup. */
export function graphHostFor(login: "instagram" | "unified"): string {
  return login === "unified" ? FACEBOOK_GRAPH_HOST : GRAPH_HOST;
}

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
    /** Meta's error_subcode: tells apart errors that share a code (e.g. 100/2534037). */
    readonly subcode: number | null = null,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

type Secrets = ReadonlyArray<string | null | undefined>;

type ErrorBody = {
  error?: { message?: string; code?: number; error_subcode?: number } | string;
  error_message?: string;
  error_type?: string;
};

async function toGraphError(
  res: Response,
  label: string,
  secrets: Secrets,
): Promise<GraphError> {
  let message = `HTTP ${res.status}`;
  let code: number | null = null;
  let subcode: number | null = null;
  try {
    const body = (await res.json()) as ErrorBody;
    if (body && typeof body.error === "object" && body.error) {
      message = body.error.message ?? message;
      code = typeof body.error.code === "number" ? body.error.code : null;
      subcode = typeof body.error.error_subcode === "number" ? body.error.error_subcode : null;
    } else if (typeof body?.error_message === "string") {
      message = body.error_message;
    }
  } catch {
    // Non-JSON error body: keep the status line only.
  }
  return new GraphError(
    redactSecrets(`${label}: ${message}`, secrets),
    res.status,
    code,
    subcode,
  );
}

async function send(
  url: URL,
  init: RequestInit,
  label: string,
  secrets: Secrets,
): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    // Only the error's name: some runtimes put the request URL in the message.
    throw new GraphError(
      redactSecrets(`${label}: network error (${(err as Error).name})`, secrets),
      0,
      null,
    );
  }
}

async function readJson<T>(res: Response, label: string): Promise<T> {
  const body = (await res.json().catch(() => null)) as T | null;
  if (!body || typeof body !== "object") {
    throw new GraphError(`${label}: unexpected response`, res.status, null);
  }
  return body;
}

/** Step 1 of OAuth: authorization code → short-lived token (~1 hour). */
export async function exchangeCode(input: {
  appId: string;
  appSecret: string;
  redirectUri: string;
  code: string;
}): Promise<{ accessToken: string }> {
  const label = "code exchange";
  const secrets = [input.appSecret, input.code];
  const res = await send(
    new URL("https://api.instagram.com/oauth/access_token"),
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: input.appId,
        client_secret: input.appSecret,
        grant_type: "authorization_code",
        redirect_uri: input.redirectUri,
        code: input.code,
      }).toString(),
    },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);

  type Row = { access_token?: string };
  const body = await readJson<Row & { data?: Row[] }>(res, label);
  const row = Array.isArray(body.data) ? body.data[0] : body;
  if (typeof row?.access_token !== "string") {
    throw new GraphError(`${label}: no access_token in response`, res.status, null);
  }
  return { accessToken: row.access_token };
}

type TokenResponse = { access_token?: string; expires_in?: number };

function parseToken(
  body: TokenResponse,
  label: string,
  status: number,
): { accessToken: string; expiresInSeconds: number | null } {
  if (typeof body.access_token !== "string") {
    throw new GraphError(`${label}: no access_token in response`, status, null);
  }
  return {
    accessToken: body.access_token,
    expiresInSeconds:
      typeof body.expires_in === "number" ? body.expires_in : null,
  };
}

/** Step 2 of OAuth: short-lived → long-lived token (~60 days). */
export async function exchangeForLongLived(input: {
  appSecret: string;
  shortLivedToken: string;
}): Promise<{ accessToken: string; expiresInSeconds: number | null }> {
  const label = "long-lived exchange";
  const secrets = [input.appSecret, input.shortLivedToken];
  // Documented as query parameters only. This URL is never logged.
  const url = new URL(`${GRAPH_HOST}/access_token`);
  url.searchParams.set("grant_type", "ig_exchange_token");
  url.searchParams.set("client_secret", input.appSecret);
  url.searchParams.set("access_token", input.shortLivedToken);

  const res = await send(url, { method: "GET" }, label, secrets);
  if (!res.ok) throw await toGraphError(res, label, secrets);
  return parseToken(await readJson<TokenResponse>(res, label), label, res.status);
}

/**
 * Exchanges a still-valid long-lived token for a fresh ~60-day one.
 *
 * Tries the token in the Authorization header first. Meta documents this
 * endpoint with a query parameter only, so if the header form is refused the
 * call is repeated once with the query form (refreshing is safe to repeat).
 * `usedQueryFallback` tells the caller which form worked, so the logs show
 * whether the fallback is needed at all.
 */
export async function refreshLongLived(token: string): Promise<{
  accessToken: string;
  expiresInSeconds: number | null;
  usedQueryFallback: boolean;
}> {
  const label = "token refresh";
  const secrets = [token];
  const url = new URL(`${GRAPH_HOST}/refresh_access_token`);
  url.searchParams.set("grant_type", "ig_refresh_token");

  const viaHeader = await send(
    url,
    { method: "GET", headers: { authorization: `Bearer ${token}` } },
    label,
    secrets,
  );
  if (viaHeader.ok) {
    const parsed = parseToken(
      await readJson<TokenResponse>(viaHeader, label),
      label,
      viaHeader.status,
    );
    return { ...parsed, usedQueryFallback: false };
  }
  if (viaHeader.status !== 400 && viaHeader.status !== 401) {
    throw await toGraphError(viaHeader, label, secrets);
  }
  await viaHeader.body?.cancel();

  // This URL carries the token and is never logged.
  const withQuery = new URL(url);
  withQuery.searchParams.set("access_token", token);
  const viaQuery = await send(withQuery, { method: "GET" }, label, secrets);
  if (!viaQuery.ok) throw await toGraphError(viaQuery, label, secrets);
  const parsed = parseToken(
    await readJson<TokenResponse>(viaQuery, label),
    label,
    viaQuery.status,
  );
  return { ...parsed, usedQueryFallback: true };
}

/**
 * Sends a text DM from the account. `recipient` is either a person
 * (`{ id: <IGSID> }`, a reply to their DM) or a comment
 * (`{ comment_id }`, Meta's one-time private reply to that comment).
 * Returns Meta's message ID.
 */
export async function sendTextMessage(input: {
  /** graphHostFor(login): the same path works on both setups. */
  host: string;
  token: string;
  graphVersion: string;
  accountId: string;
  recipient: { id: string } | { comment_id: string };
  text: string;
}): Promise<{ messageId: string | null }> {
  const label = "send message";
  const secrets = [input.token];
  const url = new URL(`${input.host}/${input.graphVersion}/${input.accountId}/messages`);

  const res = await send(
    url,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        recipient: input.recipient,
        message: { text: input.text },
      }),
    },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const body = await readJson<{ message_id?: string }>(res, label);
  return { messageId: typeof body.message_id === "string" ? body.message_id : null };
}

/** Posts a public reply under a comment on one of the account's posts. */
export async function replyToComment(input: {
  host: string;
  token: string;
  graphVersion: string;
  commentId: string;
  text: string;
}): Promise<{ replyId: string | null }> {
  const label = "comment reply";
  const secrets = [input.token];
  const url = new URL(
    `${input.host}/${input.graphVersion}/${encodeURIComponent(input.commentId)}/replies`,
  );

  const res = await send(
    url,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.token}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ message: input.text }).toString(),
    },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const body = await readJson<{ id?: string }>(res, label);
  return { replyId: typeof body.id === "string" ? body.id : null };
}

/** The account a token belongs to. `userId` is the professional account ID. */
export async function getMe(
  token: string,
  graphVersion: string,
): Promise<{ userId: string; username: string | null }> {
  const label = "/me";
  const secrets = [token];
  const url = new URL(`${GRAPH_HOST}/${graphVersion}/me`);
  url.searchParams.set("fields", "user_id,username");

  const res = await send(
    url,
    { method: "GET", headers: { authorization: `Bearer ${token}` } },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);

  const body = await readJson<{ user_id?: string | number; username?: string }>(
    res,
    label,
  );
  if (body.user_id === undefined || body.user_id === null) {
    throw new GraphError(`${label}: no user_id in response`, res.status, null);
  }
  return {
    userId: String(body.user_id),
    username: typeof body.username === "string" ? body.username : null,
  };
}

// ---------------------------------------------------------------------------
// Unified login (graph.facebook.com)
// ---------------------------------------------------------------------------

/**
 * Unified login: authorization code → Business Integration System User token.
 * Uses the Meta app ID and secret. Documented as a GET with query parameters;
 * this URL carries the secret and the code and is never logged.
 */
export async function exchangeUnifiedCode(input: {
  graphVersion: string;
  metaAppId: string;
  metaAppSecret: string;
  redirectUri: string;
  code: string;
}): Promise<{ accessToken: string; expiresInSeconds: number | null }> {
  const label = "unified code exchange";
  const secrets = [input.metaAppSecret, input.code];
  const url = new URL(`${FACEBOOK_GRAPH_HOST}/${input.graphVersion}/oauth/access_token`);
  url.searchParams.set("client_id", input.metaAppId);
  url.searchParams.set("client_secret", input.metaAppSecret);
  url.searchParams.set("redirect_uri", input.redirectUri);
  url.searchParams.set("code", input.code);

  const res = await send(url, { method: "GET" }, label, secrets);
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const parsed = parseToken(await readJson<TokenResponse>(res, label), label, res.status);
  // Meta omits expires_in (or sends 0) for tokens that never expire.
  return {
    accessToken: parsed.accessToken,
    expiresInSeconds:
      parsed.expiresInSeconds && parsed.expiresInSeconds > 0
        ? parsed.expiresInSeconds
        : null,
  };
}

/** The Instagram accounts a Unified login token was granted. */
export async function getAssignedInstagramAccounts(
  token: string,
  graphVersion: string,
): Promise<Array<{ id: string; username: string | null }>> {
  const label = "assigned_instagram_accounts";
  const secrets = [token];
  const url = new URL(
    `${FACEBOOK_GRAPH_HOST}/${graphVersion}/me/assigned_instagram_accounts`,
  );
  url.searchParams.set("fields", "id,username");

  const res = await send(
    url,
    { method: "GET", headers: { authorization: `Bearer ${token}` } },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const body = await readJson<{ data?: Array<{ id?: unknown; username?: unknown }> }>(
    res,
    label,
  );
  return (Array.isArray(body.data) ? body.data : []).flatMap((row) => {
    const id =
      typeof row.id === "string" || typeof row.id === "number" ? String(row.id) : null;
    if (!id) return [];
    return [{ id, username: typeof row.username === "string" ? row.username : null }];
  });
}

/**
 * Subscribes the account to this app's webhooks under Unified login. Instagram
 * Login subscriptions don't carry over, so this runs after every Unified mint.
 */
export async function subscribeAccountWebhooks(input: {
  token: string;
  graphVersion: string;
  accountId: string;
  fields: readonly string[];
}): Promise<void> {
  const label = "subscribed_apps";
  const secrets = [input.token];
  const url = new URL(
    `${FACEBOOK_GRAPH_HOST}/${input.graphVersion}/${encodeURIComponent(input.accountId)}/subscribed_apps`,
  );
  const res = await send(
    url,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${input.token}`,
        "content-type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ subscribed_fields: input.fields.join(",") }).toString(),
    },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const body = await readJson<{ success?: boolean }>(res, label);
  if (body.success !== true) {
    throw new GraphError(`${label}: Meta did not confirm the subscription`, res.status, null);
  }
}

/**
 * Reads an Instagram account by ID on graph.facebook.com. Under Unified login
 * `/me` is the system user, not the account, so the ID is always explicit.
 * Used as the token health check.
 */
export async function getInstagramAccount(input: {
  token: string;
  graphVersion: string;
  accountId: string;
}): Promise<{ id: string; username: string | null }> {
  const label = "account lookup";
  const secrets = [input.token];
  const url = new URL(
    `${FACEBOOK_GRAPH_HOST}/${input.graphVersion}/${encodeURIComponent(input.accountId)}`,
  );
  url.searchParams.set("fields", "id,username");

  const res = await send(
    url,
    { method: "GET", headers: { authorization: `Bearer ${input.token}` } },
    label,
    secrets,
  );
  if (!res.ok) throw await toGraphError(res, label, secrets);
  const body = await readJson<{ id?: unknown; username?: unknown }>(res, label);
  if (typeof body.id !== "string" && typeof body.id !== "number") {
    throw new GraphError(`${label}: no id in response`, res.status, null);
  }
  return {
    id: String(body.id),
    username: typeof body.username === "string" ? body.username : null,
  };
}
