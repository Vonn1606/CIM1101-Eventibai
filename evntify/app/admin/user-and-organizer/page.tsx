import Sidebar from "@/component/admin/Sidebar";
import Header from "@/component/admin/Header";
import CdDirectoryView, {
  type CollegeFilterOption,
  type DirectoryTab,
} from "@/component/admin/CdDirectoryView";
import { getOrganizers, getOrganizations, getAdminStats } from "@/lib/db/stats";
import { getOrganizerApplications } from "@/app/actions/organizer-application";
import { getCurrentProfile } from "@/lib/auth/server";
import { createClient } from "@/lib/supabase/server";
import "../admin.css";

// Admin pages render at request time (auth-protected, user-specific data)
export const dynamic = "force-dynamic";

export const metadata = {
  title: "Eventify - Campus Directory & Governance",
};

export default async function OrganizersPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const initialTab: DirectoryTab =
    params.tab === "organizations" ? "organizations" : "organizers";

  const supabase = await createClient();

  const [profile, organizers, organizations, applications, stats, collegesRes] =
    await Promise.all([
      getCurrentProfile(),
      getOrganizers(),
      getOrganizations(),
      getOrganizerApplications(),
      getAdminStats(),
      supabase.from("colleges").select("id, name, slug").order("name", { ascending: true }),
    ]);

  const colleges: CollegeFilterOption[] = (collegesRes.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
  }));

  const adminProfile = {
    name: profile?.fullName ?? "Admin Office",
    role: "Office of Student Affairs",
  };

  return (
    <div className="admin-root or-root">
      <div className="shell">
        <Sidebar pendingApprovals={stats.pendingApprovals} />
        <div className="content">
          <Header profile={adminProfile} />
          <main className="main">
            <CdDirectoryView
              initialTab={initialTab}
              initialOrganizers={organizers}
              initialOrganizations={organizations}
              initialApplications={applications}
              colleges={colleges}
            />
          </main>
        </div>
      </div>
    </div>
  );
}
