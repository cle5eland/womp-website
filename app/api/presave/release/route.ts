import { handleSchedule } from "@vercel/schedules";

import { isDatabaseConfigured } from "@/lib/db";
import { runPresaves } from "@/lib/presave-job";

export const maxDuration = 300;

/**
 * Hourly release-day job. `vercel.json` makes this function private: only
 * Vercel Schedules can call it. To run it by hand, use /admin/presaves.
 */
export const POST = handleSchedule(async () => {
  if (isDatabaseConfigured()) await runPresaves();
});
