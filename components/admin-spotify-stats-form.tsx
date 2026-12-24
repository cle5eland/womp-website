"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import type { SpotifyReportedStats } from "@/lib/spotify-reported-types";

const inputClass =
  "mt-2 w-full border border-white/12 bg-black/60 px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-[color:var(--accent)]/60 focus:outline-none";
const labelClass =
  "text-[10px] font-medium uppercase tracking-[0.3em] text-zinc-500";

export function AdminSpotifyStatsForm({
  current,
}: {
  current: SpotifyReportedStats | null;
}) {
  const router = useRouter();
  const [monthlyListeners, setMonthlyListeners] = useState(
    current ? String(current.monthlyListeners) : "",
  );
  const [totalStreams, setTotalStreams] = useState(
    current?.totalStreams != null ? String(current.totalStreams) : "",
  );
  const [asOf, setAsOf] = useState(current?.asOf ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/spotify-stats", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ monthlyListeners, totalStreams, asOf }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setMessage({ ok: false, text: data.error ?? "Could not save." });
        return;
      }
      setMessage({ ok: true, text: "Saved. The press kit is updated." });
      router.refresh();
    } catch {
      setMessage({ ok: false, text: "Network error. Try again." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 max-w-xl space-y-6">
      <label className="block">
        <span className={labelClass}>Monthly listeners</span>
        <input
          inputMode="numeric"
          required
          value={monthlyListeners}
          onChange={(event) => setMonthlyListeners(event.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block">
        <span className={labelClass}>All-time streams (optional)</span>
        <input
          inputMode="numeric"
          value={totalStreams}
          onChange={(event) => setTotalStreams(event.target.value)}
          className={inputClass}
        />
      </label>
      <label className="block">
        <span className={labelClass}>Date you read them</span>
        <input
          type="date"
          required
          value={asOf}
          onChange={(event) => setAsOf(event.target.value)}
          className={inputClass}
        />
      </label>
      {message ? (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-xs ${message.ok ? "text-emerald-300" : "text-red-300"}`}
        >
          {message.text}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={busy}
        className="border border-[color:var(--accent)]/50 bg-[color:var(--accent)]/15 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.25em] text-white transition hover:bg-[color:var(--accent)]/30 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Saving…" : "Save"}
      </button>
    </form>
  );
}
