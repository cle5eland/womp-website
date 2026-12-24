"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import {
  type PresaveCampaign,
  type PresaveCounts,
  formatReleaseDate,
  spotifyAlbumUrl,
} from "@/lib/presave-types";

type Campaign = PresaveCampaign & { counts: PresaveCounts };

const inputClass =
  "mt-2 w-full border border-white/12 bg-black/60 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-[color:var(--accent)]/60 focus:outline-none";
const primaryClass =
  "border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 px-4 py-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-white transition hover:bg-[color:var(--accent)]/30 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryClass =
  "text-[10px] font-medium uppercase tracking-[0.25em] text-zinc-400 transition hover:text-white disabled:opacity-50";

async function send(url: string, method: string, body?: unknown) {
  try {
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json()) as Record<string, unknown>;
    return res.ok
      ? { data, error: null }
      : { data, error: String(data.error ?? "Something went wrong.") };
  } catch {
    return { data: {}, error: "Network error. Try again." };
  }
}

export function AdminPresaves({ campaigns }: { campaigns: Campaign[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function runNow() {
    setBusy(true);
    setMessage(null);
    const { data, error } = await send("/api/admin/presaves/run", "POST");
    const waiting = Array.isArray(data.waitingFor) ? data.waitingFor : [];
    setMessage(
      error ??
        [
          `Saved ${data.saved}, failed ${data.dropped}, will retry ${data.retrying}.`,
          waiting.length > 0 ? `Not found on Spotify yet: ${waiting.join(", ")}.` : "",
          data.stopped ? `Stopped early: ${data.stopped}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
    );
    setBusy(false);
    router.refresh();
  }

  async function remove(campaign: Campaign) {
    if (
      !window.confirm(
        `Delete "${campaign.title}" and its ${campaign.counts.pending} pending pre-saves? This can't be undone.`,
      )
    ) {
      return;
    }
    setBusy(true);
    const { error } = await send(`/api/admin/presaves/${campaign.id}`, "DELETE");
    setMessage(error);
    setBusy(false);
    router.refresh();
  }

  function saved() {
    setEditing(null);
    router.refresh();
  }

  return (
    <>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl leading-none text-white">Pre-saves</h1>
        <div className="flex items-center gap-5">
          <button type="button" onClick={runNow} disabled={busy} className={secondaryClass}>
            {busy ? "Working…" : "Save released now"}
          </button>
          <button
            type="button"
            onClick={() => setEditing("new")}
            className={primaryClass}
          >
            New pre-save
          </button>
        </div>
      </div>
      <p className="mt-3 max-w-xl text-xs leading-relaxed text-zinc-500">
        Once a release is out, each fan&apos;s copy is saved within about an
        hour. Until Spotify approves the Business tier, only you and five
        people you add in the Spotify dashboard can pre-save.
      </p>
      {message ? (
        <p role="status" className="mt-4 text-xs text-zinc-300">
          {message}
        </p>
      ) : null}

      {editing === "new" ? (
        <CampaignForm onSaved={saved} onCancel={() => setEditing(null)} />
      ) : null}

      <ul className="mt-6 divide-y divide-white/[0.07] border border-white/[0.09] bg-black/40">
        {campaigns.length === 0 ? (
          <li className="px-4 py-6 text-sm text-zinc-500">No pre-saves yet.</li>
        ) : null}
        {campaigns.map((campaign) => (
          <li key={campaign.id} className="px-4 py-4">
            <div className="flex flex-wrap items-center gap-4">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">
                  {campaign.title}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  {campaign.status === "live" ? (
                    <a
                      href={`/presave/${campaign.slug}`}
                      className="underline underline-offset-2 hover:text-white"
                    >
                      /presave/{campaign.slug}
                    </a>
                  ) : (
                    `Draft · /presave/${campaign.slug}`
                  )}{" "}
                  · {campaign.released ? "Out" : "Out on"}{" "}
                  {formatReleaseDate(campaign.releaseDate)}
                </p>
                {!campaign.spotifyAlbumId && !campaign.upc ? (
                  <p className="mt-1 text-[11px] text-amber-300">
                    Add the Spotify album link or UPC before release day.
                  </p>
                ) : null}
              </div>
              <p className="text-[11px] tabular-nums text-zinc-400">
                {campaign.counts.pending} waiting · {campaign.counts.saved} saved ·{" "}
                {campaign.counts.failed} failed
              </p>
              <button
                type="button"
                onClick={() =>
                  setEditing(editing === campaign.id ? null : campaign.id)
                }
                className={secondaryClass}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => remove(campaign)}
                disabled={busy}
                className={secondaryClass}
              >
                Delete
              </button>
            </div>
            {editing === campaign.id ? (
              <CampaignForm
                campaign={campaign}
                onSaved={saved}
                onCancel={() => setEditing(null)}
              />
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function CampaignForm({
  campaign,
  onSaved,
  onCancel,
}: {
  campaign?: Campaign;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState({
    title: campaign?.title ?? "",
    slug: campaign?.slug ?? "",
    releaseDate: campaign?.releaseDate ?? "",
    artworkUrl: campaign?.artworkUrl ?? "",
    spotifyAlbum: campaign?.spotifyAlbumId
      ? spotifyAlbumUrl(campaign.spotifyAlbumId)
      : "",
    upc: campaign?.upc ?? "",
  });
  const [live, setLive] = useState(campaign?.status === "live");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    const { error: failed } = await send(
      campaign ? `/api/admin/presaves/${campaign.id}` : "/api/admin/presaves",
      campaign ? "PUT" : "POST",
      { ...fields, status: live ? "live" : "draft" },
    );
    setBusy(false);
    setError(failed);
    if (!failed) onSaved();
  }

  const field = (
    name: keyof typeof fields,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className="block">
      <span className="text-[10px] font-medium uppercase tracking-[0.3em] text-zinc-500">
        {label}
      </span>
      <input
        value={fields[name]}
        onChange={(event) =>
          setFields((current) => ({ ...current, [name]: event.target.value }))
        }
        className={inputClass}
        {...props}
      />
    </label>
  );

  return (
    <form onSubmit={submit} className="mt-6 max-w-xl space-y-5">
      {field("title", "Release title", { required: true })}
      {field("releaseDate", "Release date", { type: "date", required: true })}
      {field("slug", "Link name (optional)", { placeholder: "next-single" })}
      {field("artworkUrl", "Cover art link (optional)", { type: "url" })}
      {field("spotifyAlbum", "Spotify album link", {
        placeholder: "https://open.spotify.com/album/…",
      })}
      {field("upc", "Or the UPC from your distributor", { inputMode: "numeric" })}
      <label className="flex cursor-pointer items-center gap-3 text-xs text-zinc-300">
        <input
          type="checkbox"
          checked={live}
          onChange={(event) => setLive(event.target.checked)}
          className="h-3.5 w-3.5 accent-[color:var(--accent)]"
        />
        Live (anyone with the link can open the page)
      </label>
      {error ? (
        <p role="alert" className="text-xs text-red-300">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-5">
        <button type="submit" disabled={busy} className={primaryClass}>
          {busy ? "Saving…" : "Save"}
        </button>
        <button type="button" onClick={onCancel} className={secondaryClass}>
          Cancel
        </button>
      </div>
    </form>
  );
}
