import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import {
  SPOTIFY_REPORTED_TAG,
  saveSpotifyReportedStats,
} from "@/lib/spotify-reported-stats";
import { parseReportedStats } from "@/lib/spotify-reported-types";

/** Saves the numbers an admin read in Spotify for Artists. */
export async function PUT(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    body = null;
  }
  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Malformed request." }, { status: 400 });
  }

  const parsed = parseReportedStats(body as Record<string, unknown>, new Date());
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 422 });
  }

  await saveSpotifyReportedStats(parsed.stats);
  revalidateTag(SPOTIFY_REPORTED_TAG, { expire: 0 });
  revalidatePath("/epk");
  return NextResponse.json({ ok: true });
}
