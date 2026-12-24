"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function PresaveCancel() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function cancel() {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/presave/cancel", { method: "DELETE" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={cancel}
        disabled={busy}
        className="mt-6 text-xs text-zinc-400 underline underline-offset-4 transition hover:text-white disabled:opacity-50"
      >
        {busy ? "Cancelling…" : "Cancel pre-save and delete my Spotify sign-in"}
      </button>
      {failed ? (
        <p role="alert" className="mt-2 text-xs text-red-300">
          Couldn&apos;t cancel. Try again.
        </p>
      ) : null}
    </>
  );
}
