import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import { readCampaignRequest } from "@/lib/presave-admin";
import { createCampaign } from "@/lib/presave-store";

export async function POST(request: Request) {
  const admin = await getCurrentAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const read = await readCampaignRequest(request, null);
  if (!read.ok) {
    return NextResponse.json({ error: read.error }, { status: read.status });
  }
  return NextResponse.json({ ok: true, id: await createCampaign(read.campaign) });
}
