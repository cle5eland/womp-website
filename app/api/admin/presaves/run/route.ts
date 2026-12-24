import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import { runPresaves } from "@/lib/presave-job";

export const maxDuration = 300;

/** Runs the release-day job now instead of waiting for the hourly schedule. */
export async function POST() {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  return NextResponse.json(await runPresaves());
}
