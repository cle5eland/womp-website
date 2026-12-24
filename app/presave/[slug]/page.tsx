import type { Metadata } from "next";
import { cookies } from "next/headers";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";

import { BusinessNotice } from "@/components/business-notice";
import { SpotifyIcon } from "@/components/platform-icons";
import { PresaveCancel } from "@/components/presave-cancel";
import { isDatabaseConfigured } from "@/lib/db";
import { spotifyArtistUrl } from "@/lib/epk-data";
import { getLiveCampaign, getPresaveStatus } from "@/lib/presave-store";
import { formatReleaseDate, spotifyAlbumUrl } from "@/lib/presave-types";
import {
  PRESAVE_COOKIE,
  getPresaveConfig,
  openPresaveCookie,
} from "@/lib/spotify-user-auth";

type PageProps = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const ERROR_COPY: Record<string, string> = {
  denied: "You cancelled on Spotify, so nothing was saved.",
  expired: "That took a little too long. Try again.",
  scope_missing: "Spotify didn't give permission to save the release. Try again.",
  not_open: "Pre-saves are only open to testers right now. Check back soon.",
  not_configured: "Pre-saves aren't set up yet. Check back soon.",
};

const buttonClass =
  "mt-8 inline-flex w-full items-center justify-center gap-2.5 bg-[#1ED760] px-6 py-3.5 text-xs font-semibold uppercase tracking-[0.2em] text-black transition hover:brightness-110 sm:w-auto";

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const campaign = isDatabaseConfigured()
    ? await getLiveCampaign(slug).catch(() => null)
    : null;
  if (!campaign) return { title: "Pre-save" };
  const title = `womp — ${campaign.title}`;
  const description = campaign.released
    ? "Out now on Spotify."
    : `Pre-save on Spotify. Out ${formatReleaseDate(campaign.releaseDate)}.`;
  return {
    title: { absolute: title },
    description,
    openGraph: {
      title,
      description,
      images: campaign.artworkUrl ? [{ url: campaign.artworkUrl }] : undefined,
    },
    robots: { index: false, follow: false },
  };
}

export default async function PresavePage({ params, searchParams }: PageProps) {
  if (!isDatabaseConfigured()) notFound();
  const { slug } = await params;
  const campaign = await getLiveCampaign(slug);
  if (!campaign) notFound();

  const config = getPresaveConfig();
  const presaveId = config
    ? openPresaveCookie(
        (await cookies()).get(PRESAVE_COOKIE)?.value,
        config.sessionSecret,
      )
    : null;
  const status = presaveId
    ? await getPresaveStatus(presaveId, campaign.id)
    : null;

  const { error: errorCode } = await searchParams;
  const error =
    typeof errorCode === "string" && status !== "pending"
      ? (ERROR_COPY[errorCode] ?? "Something went wrong with Spotify. Try again.")
      : null;

  return (
    <>
      <div className="grain" aria-hidden />
      <main className="relative z-10 mx-auto w-full max-w-md px-5 py-12 sm:py-16">
        <Link
          href="/"
          className="text-[10px] uppercase tracking-[0.25em] text-zinc-500 hover:text-white"
        >
          ← womp
        </Link>

        {campaign.artworkUrl ? (
          <div className="relative mt-6 aspect-square w-full overflow-hidden rounded bg-black sm:rounded-lg">
            <Image
              src={campaign.artworkUrl}
              alt={`${campaign.title} cover art`}
              fill
              priority
              unoptimized
              className="object-contain"
              sizes="28rem"
            />
          </div>
        ) : null}

        <h1 className="font-display mt-6 text-5xl uppercase leading-[0.95] text-white">
          {campaign.title}
        </h1>
        <p className="mt-2 text-[11px] uppercase tracking-[0.25em] text-zinc-400">
          womp ·{" "}
          {campaign.released
            ? "Out now"
            : `Out ${formatReleaseDate(campaign.releaseDate)}`}
        </p>

        {error ? (
          <p
            role="alert"
            className="mt-6 border border-red-500/40 bg-red-500/[0.07] px-4 py-3 text-sm text-red-200"
          >
            {error}
          </p>
        ) : null}

        {campaign.released ? (
          <>
            {status === "saved" ? (
              <p className="mt-6 text-sm leading-relaxed text-zinc-300">
                It&apos;s in your Spotify library. Thanks for pre-saving.
              </p>
            ) : null}
            <a
              href={
                campaign.spotifyAlbumId
                  ? spotifyAlbumUrl(campaign.spotifyAlbumId)
                  : spotifyArtistUrl
              }
              target="_blank"
              rel="noreferrer"
              className={buttonClass}
            >
              <SpotifyIcon className="h-5 w-5" />
              Listen on Spotify
            </a>
          </>
        ) : status === "pending" ? (
          <div role="status">
            <p className="mt-6 text-sm leading-relaxed text-zinc-300">
              You&apos;re in. We&apos;ll save it to your Spotify library when it
              comes out.
            </p>
            <PresaveCancel />
          </div>
        ) : (
          <>
            {/* A plain link: Next must not prefetch the redirect to Spotify. */}
            <a
              href={`/api/presave/${encodeURIComponent(campaign.slug)}/connect`}
              className={buttonClass}
            >
              <SpotifyIcon className="h-5 w-5" />
              Pre-save on Spotify
            </a>
            <p className="mt-4 text-xs leading-relaxed text-zinc-500">
              Spotify will ask you to let us add to your library. We use that
              once, to save this release on release day, then delete your
              Spotify sign-in. We won&apos;t follow anyone, change your
              playlists or save anything else.
            </p>
          </>
        )}

        <div className="mt-12 border-t border-white/[0.08] pt-4">
          <BusinessNotice />
        </div>
      </main>
    </>
  );
}
