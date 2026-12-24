import Link from "next/link";

import { businessNotice } from "@/lib/epk-data";

/** Footer line naming the legal operator, with the contact and privacy links. */
export function BusinessNotice() {
  return (
    <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
      {businessNotice}{" "}
      <Link
        href="/privacy"
        className="underline underline-offset-2 transition hover:text-white"
      >
        Privacy
      </Link>
    </p>
  );
}
