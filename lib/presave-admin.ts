import "server-only";

import { isValidSlug, normalizeSlug } from "@/lib/gate-types";
import { isCampaignSlugTaken } from "@/lib/presave-store";
import { type CampaignInput, parseCampaign } from "@/lib/presave-types";

/** Reads and checks the campaign an admin submitted. */
export async function readCampaignRequest(
  request: Request,
  exceptId: string | null,
): Promise<
  | { ok: true; campaign: CampaignInput & { slug: string } }
  | { ok: false; status: number; error: string }
> {
  const body: unknown = await request.json().catch(() => null);
  if (typeof body !== "object" || body === null) {
    return { ok: false, status: 400, error: "Malformed request." };
  }
  const fields = body as Record<string, unknown>;
  const parsed = parseCampaign(fields, new Date());
  if (!parsed.ok) return { ok: false, status: 422, error: parsed.error };

  const slug = normalizeSlug(
    typeof fields.slug === "string" && fields.slug.trim()
      ? fields.slug
      : parsed.campaign.title,
  );
  if (!isValidSlug(slug)) {
    return {
      ok: false,
      status: 422,
      error: "The link name needs letters or numbers, e.g. next-single.",
    };
  }
  if (await isCampaignSlugTaken(slug, exceptId)) {
    return { ok: false, status: 409, error: `The link name "${slug}" is taken.` };
  }
  return { ok: true, campaign: { ...parsed.campaign, slug } };
}
