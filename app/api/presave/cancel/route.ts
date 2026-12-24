import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { deletePresave } from "@/lib/presave-store";
import {
  PRESAVE_COOKIE,
  getPresaveConfig,
  openPresaveCookie,
} from "@/lib/spotify-user-auth";

/** Cancels this browser's pre-save and deletes the Spotify sign-in with it. */
export async function DELETE() {
  const config = getPresaveConfig();
  const jar = await cookies();
  const id = config
    ? openPresaveCookie(jar.get(PRESAVE_COOKIE)?.value, config.sessionSecret)
    : null;
  if (id) await deletePresave(id);
  const response = NextResponse.json({ ok: true });
  response.cookies.delete(PRESAVE_COOKIE);
  return response;
}
