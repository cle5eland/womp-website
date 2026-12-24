import { NextResponse } from "next/server";

import { getCurrentAdmin } from "@/lib/admin-auth";
import { readCampaignRequest } from "@/lib/presave-admin";
import { deleteCampaign, updateCampaign } from "@/lib/presave-store";

type Context = { params: Promise<{ id: string }> };

const notSignedIn = () =>
  NextResponse.json({ error: "Not signed in." }, { status: 401 });
const notFound = () =>
  NextResponse.json({ error: "Pre-save not found." }, { status: 404 });

export async function PUT(request: Request, context: Context) {
  if (!(await getCurrentAdmin())) return notSignedIn();
  const { id } = await context.params;
  const read = await readCampaignRequest(request, id);
  if (!read.ok) {
    return NextResponse.json({ error: read.error }, { status: read.status });
  }
  return (await updateCampaign(id, read.campaign))
    ? NextResponse.json({ ok: true })
    : notFound();
}

export async function DELETE(_request: Request, context: Context) {
  if (!(await getCurrentAdmin())) return notSignedIn();
  const { id } = await context.params;
  return (await deleteCampaign(id)) ? NextResponse.json({ ok: true }) : notFound();
}
