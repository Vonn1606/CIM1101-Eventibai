import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { getCurrentProfile } from "@/lib/auth/server";
import { isDepartmentId, getDepartment } from "@/lib/department";

export type AdminStats = {
  totalStudents: number;
  totalOrganizations: number;
  scheduledEvents: number;
  pendingApprovals: number;
};

export const getAdminStats = cache(async (): Promise<AdminStats> => {
  const supabase = await createClient();

  const now = new Date();
  const in30Days = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const [studentsRes, orgsRes, eventsRes, pendingRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "student"),
    supabase
      .from("organizations")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("approval", "approved")
      .not("status", "in", '("draft","suspended","cancelled","completed")')
      .gte("starts_at", now.toISOString())
      .lte("starts_at", in30Days.toISOString()),
    supabase
      .from("event_approvals")
      .select("id", { count: "exact", head: true })
      .or("decision.is.null,decision.eq.pending"),
  ]);

  return {
    totalStudents: studentsRes.count ?? 0,
    totalOrganizations: orgsRes.count ?? 0,
    scheduledEvents: eventsRes.count ?? 0,
    pendingApprovals: pendingRes.count ?? 0,
  };
});

export type ApprovalItem = {
  id: string;
  eventId: string;
  eventTitle: string;
  org: string;
  dept: string;
  venue: string;
  venueNote: string;
  date: string;
  when: string;
  submittedAt: string;
  submittedBy: string;
  contactEmail: string;
  decision: "pending" | "approved" | "rejected" | "returned" | "declined" | null;
  decidedAt: string | null;
  notes: string | null;
  seatsTotal: number;
  seatsExpected: number;
  category: string;
  brief: string;
  safetyCheck: string;
  capacityNote: string;
  risk: string;
  documents: { name: string; meta: string }[];
  endorsements: string[];
  revision?: number;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  resubmittedAt?: string | null;
  supersedesId?: string | null;
  previousNote?: string | null;
};

type ApprovalRow = {
  id: string;
  submitted_at: string;
  decision: "pending" | "approved" | "rejected" | "returned" | "declined" | null;
  decided_at: string | null;
  decision_note: string | null;
  brief: string | null;
  capacity_note: string | null;
  safety_check: string | null;
  seats_expected: number | null;
  risk: string | null;
  revision?: number | null;
  changes?: Record<string, { from: unknown; to: unknown }> | null;
  resubmitted_at?: string | null;
  supersedes_id?: string | null;
  is_current?: boolean | null;
  events: {
    id: string;
    title: string | null;
    category: string | null;
    total_capacity: number | null;
    starts_at: string | null;
    ends_at: string | null;
    description: string[] | string | null;
    summary: string | null;
    organizations: { name: string | null; dept_label: string | null } | null;
    colleges: { name: string | null } | null;
    venues: { name: string | null; details: string | null } | null;
  } | null;
  event_documents: Array<{ kind?: string; label?: string; file_url?: string }> | null;
  profiles: { full_name: string | null; email: string | null } | null;
};

export const getApprovals = cache(async (): Promise<ApprovalItem[]> => {
  const supabase = await createClient();

  // Try selecting with revision/changes/is_current/supersedes_id
  let res = (await supabase
    .from("event_approvals")
    .select(`
      id, submitted_at, decision, decided_at, decision_note, brief, capacity_note, safety_check, seats_expected, risk,
      revision, changes, resubmitted_at, supersedes_id, is_current,
      events (
        id, title, category, total_capacity, starts_at, ends_at, description, summary,
        organizations ( name, dept_label ),
        colleges ( name ),
        venues ( name, details )
      ),
      event_documents ( kind, label, file_url ),
      profiles!submitted_by ( full_name, email )
    `)
    .order("submitted_at", { ascending: false })
    .limit(25)) as { data: ApprovalRow[] | null; error: { message: string } | null };

  // Fallback to legacy select if migration has not run yet in DB
  if (res.error && res.error.message.includes("does not exist")) {
    res = (await supabase
      .from("event_approvals")
      .select(`
        id, submitted_at, decision, decided_at, decision_note, brief, capacity_note, safety_check, seats_expected, risk,
        events (
          id, title, category, total_capacity, starts_at, ends_at, description, summary,
          organizations ( name, dept_label ),
          colleges ( name ),
          venues ( name, details )
        ),
        event_documents ( kind, label, file_url ),
        profiles!submitted_by ( full_name, email )
      `)
      .order("submitted_at", { ascending: false })
      .limit(25)) as unknown as { data: ApprovalRow[] | null; error: { message: string } | null };
  }

  const { data, error } = res;
  if (error || !data) return [];

  // Filter out superseded rows where is_current is explicitly false
  const rawList = data.filter((row) => row.is_current !== false);

  // Build lookup of previous notes for superseded rows
  const noteById: Record<string, string> = {};
  for (const r of data) {
    if (r.id && r.decision_note) {
      noteById[r.id] = r.decision_note;
    }
  }


  return rawList.map((row) => {
    const ev = row.events;
    const startsAt = ev?.starts_at ? new Date(ev.starts_at) : null;
    const endsAt = ev?.ends_at ? new Date(ev.ends_at) : null;
    const dateStr = startsAt
      ? startsAt.toLocaleDateString("en-US", { timeZone: "Asia/Manila", month: "short", day: "numeric", year: "numeric" })
      : "TBD";
    const startTimeStr = startsAt
      ? startsAt.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })
      : "";
    const endTimeStr = endsAt
      ? endsAt.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit" })
      : "";
    const whenStr = startTimeStr
      ? `${dateStr} · ${startTimeStr}${endTimeStr ? ` – ${endTimeStr}` : ""}`
      : dateStr;

    const desc = Array.isArray(ev?.description)
      ? ev.description.join(" ")
      : ev?.description || ev?.summary || row.brief || "";

    const docsList = Array.isArray(row.event_documents) ? row.event_documents : [];
    const documents = docsList
      .filter((d: { kind?: string }) => d.kind === "document")
      .map((d: { label?: string; file_url?: string }) => ({
        name: d.label ?? "Document",
        meta: d.file_url ?? "Attached file",
      }));
    const endorsements = docsList
      .filter((d: { kind?: string }) => d.kind === "endorsement")
      .map((d: { label?: string }) => d.label ?? "Endorsement");

    const rawRisk = row.risk ?? "standard";
    const formattedRisk = rawRisk.charAt(0).toUpperCase() + rawRisk.slice(1);

    return {
      id: row.id,
      eventId: ev?.id ?? "",
      eventTitle: ev?.title ?? "Untitled Event",
      org: ev?.organizations?.name ?? ev?.colleges?.name ?? "Unknown Org",
      dept: ev?.colleges?.name ?? ev?.organizations?.dept_label ?? "",
      venue: ev?.venues?.name ?? "",
      venueNote: ev?.venues?.details ?? "",
      date: dateStr,
      when: whenStr,
      submittedAt: row.submitted_at,
      submittedBy: row.profiles?.full_name ?? row.profiles?.email ?? "Unknown",
      contactEmail: row.profiles?.email ?? "",
      decision: row.decision ?? "pending",
      decidedAt: row.decided_at,
      notes: row.decision_note ?? null,
      seatsTotal: ev?.total_capacity ?? 0,
      seatsExpected: row.seats_expected || ev?.total_capacity || 0,
      category: ev?.category ?? "",
      brief: desc || `Category: ${ev?.category || "General"}`,
      safetyCheck: row.safety_check ?? "Not recorded",
      capacityNote: row.capacity_note ?? "",
      risk: formattedRisk,
      documents,
      endorsements,
      revision: row.revision ?? 1,
      changes: row.changes ?? null,
      resubmittedAt: row.resubmitted_at ?? null,
      supersedesId: row.supersedes_id ?? null,
      previousNote: row.supersedes_id ? (noteById[row.supersedes_id] ?? null) : null,
    };
  });
});

export type EventDirectoryItem = {
  id: string;
  slug: string;
  title: string;
  org: string;
  dept: string;
  collegeSlug: string;
  collegeShort: string;
  venue: string;
  date: string;
  registered: number;
  capacity: number;
  status: string;
  approval: string;
  category: string;
  bannerColor: string;
};

export const getEventsDirectory = cache(async (
  page = 1,
  pageSize = 10
): Promise<{ items: EventDirectoryItem[]; total: number }> => {
  const supabase = await createClient();
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const { data, error, count } = await supabase
    .from("events")
    .select(
      `id, slug, title, category, total_capacity, status, approval, starts_at, banner_color,
      organizations ( name ),
      colleges ( name, slug ),
      venues ( name )`,
      { count: "exact" }
    )
    .order("starts_at", { ascending: false })
    .range(from, to);

  if (error) {
    console.error("[getEventsDirectory] Failed to fetch events:", error.message);
    return { items: [], total: 0 };
  }
  if (!data || data.length === 0) return { items: [], total: 0 };

  const eventIds = ((data ?? []) as Array<{ id: string }>).map((e) => e.id);

  // Read registered_count directly from event_stats view for exact counts without fetching registration rows
  const { data: statsRows } = await supabase
    .from("event_stats")
    .select("event_id, registered_count")
    .in("event_id", eventIds);

  const regCounts: Record<string, number> = {};
  if (statsRows) {
    (statsRows as Array<{ event_id: string; registered_count: number | null }>).forEach((s) => {
      regCounts[s.event_id] = Number(s.registered_count ?? 0);
    });
  }


  type DirectoryRow = {
    id: string;
    slug: string;
    title: string;
    category: string | null;
    total_capacity: number | null;
    status: string;
    approval: string;
    starts_at: string | null;
    banner_color: string | null;
    organizations: { name: string | null } | null;
    colleges: { name: string | null; slug: string | null } | null;
    venues: { name: string | null } | null;
  };

  const items: EventDirectoryItem[] = (data as unknown as DirectoryRow[]).map((row) => {
    const collegeName: string = row.colleges?.name ?? "";
    const collegeSlug: string = row.colleges?.slug ?? "";
    const collegeShort = isDepartmentId(collegeSlug)
      ? getDepartment(collegeSlug).short
      : collegeName.split(" ").slice(-1)[0] || "Unknown";
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      org: row.organizations?.name ?? row.colleges?.name ?? "",
      dept: collegeName,
      collegeSlug,
      collegeShort,
      venue: row.venues?.name ?? "",
      date: row.starts_at
        ? new Date(row.starts_at).toLocaleDateString("en-US", {
          timeZone: "Asia/Manila",
          month: "short",
          day: "numeric",
          year: "numeric",
        })
        : "TBD",
      registered: regCounts[row.id] ?? 0,
      capacity: row.total_capacity ?? 0,
      status: row.status,
      approval: row.approval,
      category: row.category ?? "",
      bannerColor: row.banner_color ?? "#1e2022",
    };
  });

  return { items, total: count ?? 0 };
});

export const getPendingApprovalsCount = cache(async (): Promise<number> => {
  const supabase = await createClient();
  const { count } = await supabase
    .from("event_approvals")
    .select("id", { count: "exact", head: true })
    .or("decision.is.null,decision.eq.pending");
  return count ?? 0;
});

export type OrganizerItem = {
  id: string;
  name: string;
  role: string;
  org: string;
  organizations: { id: string; name: string; position: string }[];
  college: string;
  email: string;
  pendingProposals: number;
  activeEvents: number;
  approvedEvents: number;
};

type OrganizerProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  student_number: string | null;
  colleges: { name: string | null } | null;
  organization_members: Array<{
    position: string | null;
    organization_id: string | null;
    organizations: { name: string | null } | null;
  }> | null;
};

export const getOrganizers = cache(async (): Promise<OrganizerItem[]> => {
  const supabase = await createClient();

  const { data, error } = (await supabase
    .from("profiles")
    .select(`
      id, full_name, email, student_number,
      colleges ( name ),
      organization_members ( position, organization_id, organizations ( name ) )
    `)
    .eq("role", "organizer")) as unknown as {
      data: OrganizerProfileRow[] | null;
      error: { message: string } | null;
    };

  if (error || !data) return [];

  // Collect all org IDs so we can batch-query pending + active counts
  const orgIds = new Set<string>();

  data.forEach((p) => {
    const members = Array.isArray(p.organization_members) ? p.organization_members : [];
    members.forEach((m) => {
      if (m.organization_id) orgIds.add(m.organization_id);
    });
  });

  // Fix #4: Run pending + active counts in parallel (avoid sequential round-trips)
  const pendingByOrg: Record<string, number> = {};
  const activeByOrg: Record<string, number> = {};
  if (orgIds.size > 0) {
    const ids = Array.from(orgIds);

    const [pendingRes, activeRes, approvedRes] = await Promise.all([
      supabase
        .from("event_approvals")
        .select("events!inner(organization_id)")
        .eq("decision", "pending")
        .in("events.organization_id", ids) as unknown as Promise<{
          data: Array<{ events: { organization_id: string | null } | null }> | null;
        }>,
      supabase
        .from("events")
        .select("organization_id")
        .in("organization_id", ids)
        .eq("approval", "approved")
        .eq("status", "open") as unknown as Promise<{
          data: Array<{ organization_id: string | null }> | null;
        }>,
      supabase
        .from("events")
        .select("organization_id")
        .in("organization_id", ids)
        .eq("approval", "approved") as unknown as Promise<{
          data: Array<{ organization_id: string | null }> | null;
        }>,
    ]);

    if (pendingRes.data) {
      pendingRes.data.forEach((r) => {
        const oid = r.events?.organization_id ?? undefined;
        if (oid) pendingByOrg[oid] = (pendingByOrg[oid] ?? 0) + 1;
      });
    }
    if (activeRes.data) {
      activeRes.data.forEach((r) => {
        const oid = r.organization_id;
        if (oid) activeByOrg[oid] = (activeByOrg[oid] ?? 0) + 1;
      });
    }
    const approvedByOrg: Record<string, number> = {};
    if (approvedRes.data) {
      approvedRes.data.forEach((r) => {
        const oid = r.organization_id;
        if (oid) approvedByOrg[oid] = (approvedByOrg[oid] ?? 0) + 1;
      });
    }

    return data.map((p) => {
      const members = Array.isArray(p.organization_members) ? p.organization_members : [];
      const member = members[0] ?? null;
      const orgId = member?.organization_id ?? undefined;
      const organizations = members
        .filter((m): m is { position: string | null; organization_id: string; organizations: { name: string | null } | null } =>
          Boolean(m.organization_id)
        )
        .map((m) => ({
          id: m.organization_id,
          name: m.organizations?.name ?? "Unknown Organization",
          position: m.position ?? "Member",
        }));

      const approvedEvents = organizations.reduce(
        (sum, o) => sum + (approvedByOrg[o.id] ?? 0),
        0
      );

      return {
        id: p.id,
        name: p.full_name ?? "Unknown",
        role: member?.position ?? "Member",
        org: member?.organizations?.name ?? "Unaffiliated",
        organizations,
        college: p.colleges?.name ?? "Unknown",
        email: p.email ?? (p.student_number ? `${p.student_number}@ue.edu.ph` : ""),
        pendingProposals: orgId ? (pendingByOrg[orgId] ?? 0) : 0,
        activeEvents: orgId ? (activeByOrg[orgId] ?? 0) : 0,
        approvedEvents,
      };
    });
  }

  return data.map((p) => ({
    id: p.id,
    name: p.full_name ?? "Unknown",
    role: "Member",
    org: "Unaffiliated",
    organizations: [],
    college: p.colleges?.name ?? "Unknown",
    email: p.email ?? (p.student_number ? `${p.student_number}@ue.edu.ph` : ""),
    pendingProposals: 0,
    activeEvents: 0,
    approvedEvents: 0,
  }));
});

export type FeaturedEventItem = {
  title: string;
  starts_at: string | null;
  venue: string;
  status: string;
  summary?: string | null;
};

export const getFeaturedEvent = cache(async (): Promise<FeaturedEventItem | null> => {
  const supabase = await createClient();

  // Query explicitly featured events that are approved and upcoming
  type FeaturedRow = {
    title: string | null;
    starts_at: string | null;
    status: string | null;
    summary: string | null;
    description: string[] | string | null;
    venues: { name: string | null } | null;
  };

  const { data, error } = (await supabase
    .from("events")
    .select(`title, starts_at, status, summary, description, is_featured, venues ( name )`)
    .eq("approval", "approved")
    .not("status", "in", '("draft","suspended","cancelled","completed")')
    .eq("is_featured", true)
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(1)
    .maybeSingle()) as unknown as {
      data: FeaturedRow | null;
      error: { message: string } | null;
    };

  if (error || !data) return null;

  return {
    title: data.title ?? "Untitled Event",
    starts_at: data.starts_at ?? null,
    venue: data.venues?.name ?? "Campus Venue",
    status: data.status ?? "scheduled",
    summary: data.summary ?? (Array.isArray(data.description) ? data.description[0] : null),
  };
});

export type UpcomingEventItem = {
  id: string;
  title: string;
  starts_at: string | null;
  venue: string;
  category: string | null;
};

export const getUpcomingEvents = cache(async (limit = 4): Promise<UpcomingEventItem[]> => {
  const supabase = await createClient();

  type UpcomingRow = {
    id: string;
    title: string | null;
    starts_at: string | null;
    category: string | null;
    venues: { name: string | null } | null;
  };

  const { data, error } = (await supabase
    .from("events")
    .select(`id, title, starts_at, category, venues ( name )`)
    .eq("approval", "approved")
    .not("status", "in", '("draft","suspended","cancelled","completed")')
    .gte("starts_at", new Date().toISOString())
    .order("starts_at", { ascending: true })
    .limit(limit)) as unknown as {
      data: UpcomingRow[] | null;
      error: { message: string } | null;
    };

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    title: row.title ?? "Untitled",
    starts_at: row.starts_at ?? null,
    venue: row.venues?.name ?? "TBD",
    category: row.category ?? null,
  }));
});

export const getAdminProfile = cache(async (): Promise<{ name: string; role: string }> => {
  const profile = await getCurrentProfile();
  return {
    name: profile?.fullName ?? "Admin Office",
    role: "Office of Student Affairs",
  };
});

// ── Calendar Events ───────────────────────────────────────────────────────────

export type CalendarEventItem = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  category: string | null;
  venue: string;
  slug: string;
};

/** Fetch all approved, non-cancelled/suspended events starting in the given
 *  Manila-local calendar month. `month` is 0-based (Jan = 0). */
export const getCalendarEvents = cache(async (
  year: number,
  month: number
): Promise<CalendarEventItem[]> => {
  const supabase = await createClient();

  // Asia/Manila = UTC+8; local midnight = UTC − 8 h
  const manilaOffsetMs = 8 * 60 * 60 * 1000;
  const monthStart = new Date(Date.UTC(year, month, 1) - manilaOffsetMs).toISOString();
  const monthEnd = new Date(Date.UTC(year, month + 1, 1) - manilaOffsetMs).toISOString();


  type CalendarRow = {
    id: string;
    title: string | null;
    starts_at: string | null;
    ends_at: string | null;
    category: string | null;
    slug: string | null;
    venues: { name: string | null } | null;
  };

  const { data, error } = (await supabase
    .from("events")
    .select(`id, title, starts_at, ends_at, category, slug, venues ( name )`)
    .eq("approval", "approved")
    .not("status", "in", '("draft","suspended","cancelled","completed")')
    .gte("starts_at", monthStart)
    .lt("starts_at", monthEnd)
    .order("starts_at", { ascending: true })) as unknown as {
      data: CalendarRow[] | null;
      error: { message: string } | null;
    };

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    title: row.title ?? "Untitled",
    starts_at: row.starts_at ?? "",
    ends_at: row.ends_at ?? null,
    category: row.category ?? null,
    venue: row.venues?.name ?? "TBD",
    slug: row.slug ?? "",
  }));
});

// ── Organizations Directory (Admin A1) ────────────────────────────────────────

export type OrganizationItem = {
  id: string;
  name: string;
  shortName: string;
  initials: string;
  college: string;
  collegeSlug: string;
  leadName: string;
  memberCount: number;
  upcomingEvents: number;
  status: "active" | "suspended";
  suspendedReason?: string | null;
};

export type OrganizationSummary = OrganizationItem;

type OrgMemberRow = {
  position: string | null;
  profiles: { full_name: string | null } | null;
};

type OrgQueryRow = {
  id: string;
  name: string;
  short_name: string | null;
  initials: string | null;
  dept_label: string | null;
  // `status` column added by migration 20261128000003 — may not exist yet; derive from is_suspended
  status?: string | null;
  is_suspended: boolean | null;
  suspended_reason: string | null;
  colleges: { name: string | null; slug: string | null } | null;
  organization_members: OrgMemberRow[] | null;
};

function getPositionRank(pos?: string | null): number {
  const p = (pos ?? "").toLowerCase();
  if (/\bpresident\b/.test(p) && !/vice/.test(p)) return 5;
  if (/lead|chair|head/.test(p)) return 4;
  if (/vice|vp/.test(p)) return 3;
  if (/secretary|treasurer|director|officer/.test(p)) return 2;
  return 1;
}

export const getOrganizations = cache(async (): Promise<OrganizationItem[]> => {
  const supabase = await createClient();
  const nowIso = new Date().toISOString();

  // Select without `status` column (added by migration 20261128000003 which may not be applied yet).
  // `status` is derived from `is_suspended` below so we never need the column here.
  let res = (await supabase
    .from("organizations")
    .select(`
      id, name, short_name, initials, dept_label, is_suspended, suspended_reason,
      colleges ( name, slug ),
      organization_members ( position, profiles ( full_name ) )
    `)
    .order("name", { ascending: true })) as unknown as {
      data: OrgQueryRow[] | null;
      error: { message: string } | null;
    };

  // Fallback: if suspended_reason column is also missing (pre-migration), retry without it
  if (res.error && res.error.message.includes("does not exist")) {
    res = (await supabase
      .from("organizations")
      .select(`
        id, name, short_name, initials, dept_label, is_suspended,
        colleges ( name, slug ),
        organization_members ( position, profiles ( full_name ) )
      `)
      .order("name", { ascending: true })) as unknown as {
        data: OrgQueryRow[] | null;
        error: { message: string } | null;
      };
  }

  const { data, error } = res;

  if (error || !data) {
    console.error("[getOrganizations] Failed to fetch organizations:", error?.message);
    return [];
  }

  const orgIds = data.map((r) => r.id);
  const memberCountByOrg: Record<string, number> = {};
  const upcomingByOrg: Record<string, number> = {};

  if (orgIds.length > 0) {
    const [rpcRes, eventsRes] = await Promise.all([
      supabase.rpc("get_organization_member_counts", { p_org_ids: orgIds }) as unknown as Promise<{
        data: Array<{ organization_id: string; member_count: number }> | null;
        error: { message: string } | null;
      }>,
      supabase
        .from("events")
        .select("organization_id")
        .in("organization_id", orgIds)
        .gte("starts_at", nowIso)
        .neq("status", "cancelled") as unknown as Promise<{
          data: Array<{ organization_id: string }> | null;
        }>,
    ]);

    if (!rpcRes.error && rpcRes.data) {
      rpcRes.data.forEach((r) => {
        memberCountByOrg[r.organization_id] = Number(r.member_count ?? 0);
      });
    }
    if (eventsRes.data) {
      eventsRes.data.forEach((ev) => {
        if (ev.organization_id) {
          upcomingByOrg[ev.organization_id] = (upcomingByOrg[ev.organization_id] ?? 0) + 1;
        }
      });
    }
  }

  return data.map((row) => {
    const members = Array.isArray(row.organization_members) ? row.organization_members : [];
    const sortedMembers = [...members].sort(
      (a, b) => getPositionRank(b.position) - getPositionRank(a.position)
    );
    const leadName = sortedMembers[0]?.profiles?.full_name ?? "Unassigned";
    const memberCount = memberCountByOrg[row.id] ?? members.length;
    const upcomingEvents = upcomingByOrg[row.id] ?? 0;

    // Derive status from is_suspended (status column may not exist yet in DB)
    const status: "active" | "suspended" =
      Boolean(row.is_suspended) ? "suspended" : "active";

    const collegeSlug = row.colleges?.slug ?? "";
    const college =
      row.colleges?.name ??
      (isDepartmentId(collegeSlug) ? getDepartment(collegeSlug).label : row.dept_label ?? "Unassigned");

    const initials =
      row.initials ||
      row.short_name?.slice(0, 3).toUpperCase() ||
      row.name
        .split(/\s+/)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();

    return {
      id: row.id,
      name: row.name,
      shortName: row.short_name ?? "",
      initials,
      college,
      collegeSlug,
      leadName,
      memberCount,
      upcomingEvents,
      status,
      suspendedReason: row.suspended_reason ?? null,
    };
  });
});

