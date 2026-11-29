import { cache } from "react";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export interface UserOrganization {
  id: string;
  name: string;
  position: string;
  deptLabel?: string | null;
  collegeName?: string | null;
  shortName?: string | null;
  initials?: string | null;
  category?: string | null;
  memberCount?: number;
  upcomingEventsCount?: number;
  isSuspended?: boolean;
}

/**
 * Internal cached fetcher deduped by userId across a single server request,
 * even when callers pass different Supabase client instances.
 */
const getMyOrganizationsCached = cache(async (userId: string): Promise<UserOrganization[]> => {
  const supabase = await createClient();
  // Select without `status` column — it's added by migration 20261128000003 which may not
  // be applied yet. Derive suspension state from `is_suspended` only to avoid DB errors.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let orgRes = await (supabase as any)
    .from("organization_members")
    .select(`
      position,
      organization_id,
      organizations (
        id,
        name,
        dept_label,
        short_name,
        initials,
        college_id,
        is_suspended,
        colleges ( name, short_name )
      )
    `)
    .eq("user_id", userId);

  // Fallback if any other column is missing
  if (orgRes.error && String(orgRes.error.message ?? "").includes("does not exist")) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    orgRes = await (supabase as any)
      .from("organization_members")
      .select(`
        position,
        organization_id,
        organizations (
          id,
          name,
          dept_label,
          short_name,
          initials,
          college_id,
          is_suspended,
          colleges ( name, short_name )
        )
      `)
      .eq("user_id", userId);
  }

  const { data, error } = orgRes;

  if (error || !data) return [];

  const orgs: UserOrganization[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (data as any[]).forEach((row) => {
    const org = row.organizations;
    if (org && org.id) {
      const collegeName = org.colleges?.name ?? null;
      const deptLabel = org.dept_label ?? collegeName ?? null;
      const category = deptLabel || collegeName || "Student Organization";

      orgs.push({
        id: org.id as string,
        name: (org.name ?? "Unnamed Organization") as string,
        position: (row.position ?? "Member") as string,
        deptLabel,
        collegeName,
        shortName: org.short_name ?? null,
        initials: org.initials ?? null,
        category,
        memberCount: 1,
        upcomingEventsCount: 0,
        isSuspended: Boolean(org.is_suspended),
      });
    }
  });

  if (orgs.length > 0) {
    const orgIds = orgs.map((o) => o.id);
    const nowIso = new Date().toISOString();

    // Query real member counts and real upcoming events in parallel
    await Promise.all([
      (async () => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: memberCountRows, error: rpcError } = await (supabase.rpc as any)(
            "get_organization_member_counts",
            { p_org_ids: orgIds }
          );

          if (!rpcError && memberCountRows) {
            const mCounts: Record<string, number> = {};
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            memberCountRows.forEach((row: any) => {
              mCounts[row.organization_id] = Number(row.member_count);
            });
            orgs.forEach((o) => {
              if (mCounts[o.id] !== undefined) {
                o.memberCount = mCounts[o.id];
              }
            });
          } else if (rpcError) {
            // Fallback only if RPC errored
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            const { data: mRows } = await (supabase as any)
              .from("organization_members")
              .select("organization_id")
              .in("organization_id", orgIds);

            if (mRows && mRows.length > 0) {
              const mCounts: Record<string, number> = {};
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              mRows.forEach((row: any) => {
                mCounts[row.organization_id] = (mCounts[row.organization_id] || 0) + 1;
              });
              orgs.forEach((o) => {
                if (mCounts[o.id] !== undefined) {
                  o.memberCount = mCounts[o.id];
                }
              });
            }
          }
        } catch {
          // Default baseline maintained
        }
      })(),

      (async () => {
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const { data: eventRows } = await (supabase as any)
            .from("events")
            .select("organization_id")
            .in("organization_id", orgIds)
            .gte("starts_at", nowIso)
            .neq("status", "cancelled");

          if (eventRows) {
            const counts: Record<string, number> = {};
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            eventRows.forEach((e: any) => {
              counts[e.organization_id] = (counts[e.organization_id] || 0) + 1;
            });
            orgs.forEach((o) => {
              o.upcomingEventsCount = counts[o.id] ?? 0;
            });
          }
        } catch {
          // Default baseline maintained
        }
      })(),
    ]);
  }

  return orgs;
});

/**
 * Returns all organizations of which the user is an active member,
 * along with real member counts and upcoming event counts from the database.
 */
export async function getMyOrganizations(
  _supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<UserOrganization[]> {
  return getMyOrganizationsCached(userId);
}

/**
 * Resolves the active organization ID from an already-fetched organization list
 * without issuing another database query.
 */
export async function resolveActiveOrgId(orgs: UserOrganization[]): Promise<string | null> {
  const activeOrgs = orgs.filter((o) => !o.isSuspended);
  if (activeOrgs.length === 0) return null;

  const cookieStore = await cookies();
  const savedOrgId = cookieStore.get("active_org_id")?.value;

  if (savedOrgId) {
    const valid = activeOrgs.some((o) => o.id === savedOrgId);
    if (valid) return savedOrgId;
  }

  return activeOrgs[0].id;
}

/**
 * Resolves the user's active organization ID:
 * 1. Reads the `active_org_id` cookie.
 * 2. Validates that the user is actually a member of that organization.
 * 3. Falls back to the user's first organization membership.
 *
 * Wrapped in React.cache() and deduped by userId.
 */
export const getActiveOrgId = cache(async (
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<string | null> => {
  const orgs = await getMyOrganizations(supabase, userId);
  return resolveActiveOrgId(orgs);
});
