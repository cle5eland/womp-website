"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

const ADMIN_LINKS = [
  { href: "/admin/gates", label: "Gates" },
  { href: "/admin/presaves", label: "Pre-saves" },
  { href: "/admin/spotify", label: "Spotify stats" },
];

const navClass =
  "text-[10px] font-medium uppercase tracking-[0.3em] text-zinc-500";

export function AdminHeader({ email }: { email: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function signOut() {
    setBusy(true);
    await fetch("/api/admin/session", { method: "DELETE" });
    router.push("/admin/login");
    router.refresh();
  }

  return (
    <header className="flex items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
      <nav className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <span className={navClass}>womp</span>
        {ADMIN_LINKS.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            className={`${navClass} transition hover:text-white`}
          >
            {link.label}
          </Link>
        ))}
      </nav>
      <div className="flex items-center gap-4">
        <span className="hidden text-[11px] text-zinc-600 sm:inline">{email}</span>
        <button
          type="button"
          onClick={signOut}
          disabled={busy}
          className="text-[10px] font-medium uppercase tracking-[0.25em] text-zinc-500 transition hover:text-white disabled:opacity-50"
        >
          Sign out
        </button>
      </div>
    </header>
  );
}
