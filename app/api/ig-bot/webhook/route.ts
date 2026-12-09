import { after, NextResponse } from "next/server";

import { respondToEvents } from "@/lib/ig-bot/respond";
import {
  botDryRun,
  botEnabled,
  readBotSettings,
  readVerifyToken,
  throttleHours,
} from "@/lib/ig-bot/settings";
import {
  describeEvent,
  describeShape,
  handshakeChallenge,
  parseWebhook,
  signatureSource,
} from "@/lib/ig-bot/webhook";

/**
 * Instagram webhook for the keyword bot (`messages` and `comments` fields).
 *
 * Verifies the signature, acknowledges Meta right away, then replies to
 * keyword DMs and comments after the response (lib/ig-bot/respond.ts).
 *
 * Both Meta login setups post here while the bot moves between them. The
 * signature says which one sent an event: Instagram Login signs with the
 * Instagram app secret, Unified login with the Meta app secret. Only events
 * from the setup IG_BOT_LOGIN selects are acted on. The other setup's are
 * logged (IDs and payload structure, never text) and dropped, so a fan is
 * never answered twice while both subscriptions are live.
 * Every event gets one log line with IDs and the text length, never the text.
 * IG_BOT_DRY_RUN=true logs what would be sent instead of sending.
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
  const settings = result.settings;
  const { appSecret, accountId } = settings;

  // Verify before anything else, over the exact bytes Meta sent.
  const raw = new Uint8Array(await request.arrayBuffer());
  const source = signatureSource(raw, request.headers.get("x-hub-signature-256"), {
    instagram: appSecret,
    unified: settings.unified?.metaAppSecret ?? null,
  });
  if (!source) {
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

  const events = parseWebhook(body, accountId);

  if (source !== settings.login) {
    // The standby setup: log what it delivered, act on nothing.
    console.log(`[ig-bot] ${source} webhook (standby, not acted on) shape=${describeShape(body)}`);
    for (const event of events) {
      console.log(`[ig-bot] ${source} standby ${describeEvent(event)}`);
    }
    return new NextResponse("EVENT_RECEIVED", { status: 200 });
  }

  const options = { dryRun: botDryRun(), throttleHours: throttleHours() };
  // Meta wants a fast 200 and redelivers slow ones; the sends happen after
  // the response. Redeliveries are caught by the event_key dedupe anyway.
  after(async () => {
    try {
      await respondToEvents(events, settings, options);
    } catch (err) {
      console.error(`[ig-bot] webhook handling failed: ${(err as Error)?.name ?? "error"}`);
    }
  });
  return new NextResponse("EVENT_RECEIVED", { status: 200 });
}
