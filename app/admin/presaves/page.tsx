import { redirect } from "next/navigation";

import { AdminHeader } from "@/components/admin-header";
import { AdminPresaves } from "@/components/admin-presaves";
import { getCurrentAdmin } from "@/lib/admin-auth";
import { listCampaigns } from "@/lib/presave-store";

export default async function AdminPresavesPage() {
  const admin = await getCurrentAdmin();
  if (!admin) redirect("/admin/login");

  return (
    <main>
      <AdminHeader email={admin.email} />
      <AdminPresaves campaigns={await listCampaigns()} />
    </main>
  );
}
