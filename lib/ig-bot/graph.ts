import "server-only";

import { redactSecrets } from "./policy";

/**
 * Minimal client for the Instagram API with Instagram Login, for the bot.
 *
 * Rules every call here follows:
 *   - Tokens go in the `Authorization: Bearer` header wherever Meta accepts
 *     it. The two token-exchange endpoints are documented with query
 *     parameters only; for those, the URL is never logged or put in an error.
 *   - Errors carry Meta's message and code with every secret involved
 *     redacted, never a URL or a raw response body.
 */

const GRAPH_HOST = "https://graph.instagram.com";
const TIMEOUT_MS = 10_000;

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | null,
  ) {
    super(message);
    this.name = "GraphError";
  }
}

type Secrets = ReadonlyArray<string | null | undefined>;

type ErrorBody = {
  error?: { message?: string; code?: number } | string;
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
  try {
    const body = (await res.json()) as ErrorBody;
    if (body && typeof body.error === "object" && body.error) {
      message = body.error.message ?? message;
      code = typeof body.error.code === "number" ? body.error.code : null;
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
  token: string;
  graphVersion: string;
  accountId: string;
  recipient: { id: string } | { comment_id: string };
  text: string;
}): Promise<{ messageId: string | null }> {
  const label = "send message";
  const secrets = [input.token];
  const url = new URL(`${GRAPH_HOST}/${input.graphVersion}/${input.accountId}/messages`);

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
  token: string;
  graphVersion: string;
  commentId: string;
  text: string;
}): Promise<{ replyId: string | null }> {
  const label = "comment reply";
  const secrets = [input.token];
  const url = new URL(
    `${GRAPH_HOST}/${input.graphVersion}/${encodeURIComponent(input.commentId)}/replies`,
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
