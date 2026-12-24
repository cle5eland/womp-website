import { redirect } from "next/navigation";

import { AdminHeader } from "@/components/admin-header";
import { AdminSpotifyStatsForm } from "@/components/admin-spotify-stats-form";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { readSpotifyReportedStats } from "@/lib/spotify-reported-stats";

export default async function AdminSpotifyPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  const current = await readSpotifyReportedStats();

  return (
    <main>
      <AdminHeader email={admin.email} />
      <h1 className="font-display mt-8 text-3xl leading-none text-white">
        Spotify stats
      </h1>
      <p className="mt-3 max-w-xl text-xs leading-relaxed text-zinc-500">
        Spotify&apos;s API doesn&apos;t share monthly listeners or total
        streams. Copy them from Spotify for Artists and the press kit shows
        them with the date you enter. Followers and top tracks update on their
        own.
      </p>
      <AdminSpotifyStatsForm current={current} />
    </main>
  );
}
