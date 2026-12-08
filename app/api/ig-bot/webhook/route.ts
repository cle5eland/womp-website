import { NextResponse } from "next/server";

import {
  botEnabled,
  readBotSettings,
  readVerifyToken,
} from "@/lib/ig-bot/settings";
import {
  describeEvent,
  handshakeChallenge,
  parseWebhook,
  verifySignature,
} from "@/lib/ig-bot/webhook";

/**
 * Instagram webhook for the keyword bot (`messages` and `comments` fields).
 *
 * Phase 2: verify and log only. Nothing is sent to anyone. Every event gets
 * one log line with IDs and the text length, never the text itself.
 *
 * Registered in the Meta dashboard as
 * https://www.djwomp.com/api/ig-bot/webhook (www, so Meta never has to follow
 * the apex-domain redirect).
 */

export const dynamic = "force-dynamic";

/** Subscription handshake: echo `hub.challenge` if the verify token matches. */
export async function GET(request: Request) {
  const verifyToken = readVerifyToken();
  const challenge = verifyToken
    ? handshakeChallenge(new URL(request.url).searchParams, verifyToken)
    : null;

  if (challenge === null) {
    console.warn("[ig-bot] webhook handshake refused");
    return new NextResponse("Forbidden", { status: 403 });
  }
  console.log("[ig-bot] webhook handshake accepted");
  return new NextResponse(challenge, {
    status: 200,
    headers: { "content-type": "text/plain" },
  });
}

export async function POST(request: Request) {
  const result = readBotSettings();
  if (!result.ok) {
    console.warn(`[ig-bot] webhook not configured: missing ${result.missing.join(", ")}`);
    return new NextResponse("Not configured", { status: 500 });
  }
  const { appSecret, accountId } = result.settings;

  // Verify before anything else, over the exact bytes Meta sent.
  const raw = new Uint8Array(await request.arrayBuffer());
  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), appSecret)) {
    console.warn("[ig-bot] webhook rejected: bad or missing signature");
    return new NextResponse("Forbidden", { status: 403 });
  }

  if (!botEnabled()) {
    console.log("[ig-bot] webhook received while IG_BOT_ENABLED is off; ignored");
    return new NextResponse("EVENT_RECEIVED", { status: 200 });
  }

  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(raw).toString("utf8"));
  } catch {
    // Signed but unparseable: retrying won't help, so acknowledge it.
    console.warn("[ig-bot] webhook body is not JSON; ignored");
    return new NextResponse("EVENT_RECEIVED", { status: 200 });
  }

  for (const event of parseWebhook(body, accountId)) {
    console.log(`[ig-bot] ${describeEvent(event)} action=logged-only`);
  }
  return new NextResponse("EVENT_RECEIVED", { status: 200 });
}
