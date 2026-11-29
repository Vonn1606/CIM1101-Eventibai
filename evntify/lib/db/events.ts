import { createClient } from "@/lib/supabase/server";
import type { EventDetail, FeaturedEvent, CampusEvent } from "@/types/events";
import type { DepartmentId } from "@/lib/department";
import { isEventConcluded } from "@/lib/events";

// ── Types ─────────────────────────────────────────────────────────────────────

type StatsMap = Record<string, { registered_count: number; waitlisted_count: number }>;

// ── Internal helpers ──────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToEventDetail(row: any, stats: StatsMap = {}): EventDetail {
  const s = stats[row.id] ?? { registered_count: 0, waitlisted_count: 0 };
  const registered = s.registered_count;
  const capacity = row.total_capacity ?? 0;
  const seatsLeft = Math.max(0, capacity - registered);

  const features = (row.event_features ?? [])
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .sort((a: any, b: any) => a.sort_order - b.sort_order)
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((f: any) => ({
      title: f.title,
      body: f.body ?? "",
      iconType: (f.icon_type ?? "maroon") as "maroon" | "green" | "amber",
    }));

  const startsAt = row.starts_at ? new Date(row.starts_at) : null;
  const dateStr = startsAt
    ? startsAt.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      weekday: "long",
      month: "short",
      day: "numeric",
      year: "numeric",
    })
    : "";
  const timeStr = startsAt
    ? startsAt.toLocaleTimeString("en-US", { timeZone: "Asia/Manila", hour: "numeric", minute: "2-digit", hour12: true })
    : "";

  const org = row.organizations;
  const venue = row.venues;
  const college = row.colleges;

  const nowMs = Date.now();
  const startsAtMs = startsAt ? startsAt.getTime() : 0;
  const endsAtMs = row.ends_at ? new Date(row.ends_at).getTime() : startsAtMs + 2 * 60 * 60 * 1000;
  const isOngoing = nowMs >= startsAtMs && nowMs <= endsAtMs;
  const isConcluded = isEventConcluded(row);

  return {
    id: row.slug,
    dbId: row.id,
    code: row.code ?? row.slug.toUpperCase().slice(0, 10),
    title: row.title,
    org: org?.name ?? college?.name ?? "",
    orgDept: org?.dept_label ?? college?.name ?? "",
    orgInitials: org?.initials ?? college?.code ?? "",
    orgEst: org?.est_year ? `EST. '${String(org.est_year).slice(-2)}` : undefined,
    breadcrumbDept: college?.name ?? "",
    briefingEyebrow: "BRIEFING • OBJECTIVES",
    overviewTitle: "Event Overview & Scope",
    category: row.category ?? "",
    date: dateStr,
    time: timeStr,
    startsAt: row.starts_at ?? undefined,
    endsAt: row.ends_at ?? undefined,
    doorsOpen: row.doors_open_note ?? "Doors open 30 minutes before start",
    venue: venue?.name ?? "",
    venueDetails: venue?.details ?? "",
    summary: row.summary ?? "",
    description: row.description ?? [],
    features,
    totalCapacity: capacity,
    registeredCount: registered,
    seatsLeft,
    registrationDeadline: row.registration_deadline ?? "",
    bannerColor: row.banner_color ?? "#1e2022",
    qrEnabled: row.qr_enabled ?? true,
    status:
      row.status === "suspended"
        ? "SUSPENDED"
        : isConcluded
          ? "COMPLETED"
          : isOngoing
            ? "OPEN"
            : row.status === "open"
              ? seatsLeft === 0
                ? "FULL"
                : seatsLeft <= 10
                  ? "LIMITED"
                  : "OPEN"
              : "OPEN",
    coordinator: {
      name: row.coordinator_name ?? "",
      role: org?.dept_label ? `${org.dept_label} Coordinator` : "Event Coordinator",
      email: row.coordinator_email ?? "",
      phone: row.coordinator_phone ?? "",
      initials: (row.coordinator_name ?? "EC")
        .split(" ")
        .map((n: string) => n[0])
        .join("")
        .slice(0, 2)
        .toUpperCase(),
    },
    href: `/events/${row.slug}`,
  };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rowToCampusEvent(row: any, stats: StatsMap = {}): CampusEvent {
  const s = stats[row.id] ?? { registered_count: 0, waitlisted_count: 0 };
  const registered = s.registered_count;
  const capacity = row.total_capacity ?? 0;
  const seatsLeft = Math.max(0, capacity - registered);

  const startsAt = row.starts_at ? new Date(row.starts_at) : null;
  const dateStr = startsAt
    ? startsAt.toLocaleDateString("en-US", {
      timeZone: "Asia/Manila",
      month: "short",
      day: "numeric",
    })
    : "";
  const venueShort = row.venues?.name ?? "";

  const isConcluded = isEventConcluded(row);

  return {
    id: row.slug,
    code: row.code ?? "",
    org: row.organizations?.initials ?? row.organizations?.short_name ?? "",
    orgName: row.organizations?.name ?? "",
    title: row.title,
    summary: row.summary ?? "",
    date: startsAt ? `${dateStr} · ${venueShort}` : venueShort,
    venue: venueShort,
    seatsLeft,
    bannerColor: row.banner_color ?? "#1e2022",
    href: `/events/${row.slug}`,
    department: (row.colleges?.slug as DepartmentId) ?? undefined,
    tag: row.category ?? undefined,
    startsAt: row.starts_at ?? undefined,
    endsAt: row.ends_at ?? undefined,
    createdAt: row.created_at ?? undefined,
    status: isConcluded ? "completed" : "open",
  };
}

// ── Queries ───────────────────────────────────────────────────────────────────

const EVENT_SELECT = `
  id, slug, code, title, summary, description, category,
  starts_at, ends_at, total_capacity, status, approval,
  is_featured, featured_rank, registration_deadline,
  coordinator_name, coordinator_email, coordinator_phone,
  banner_color, created_at,
  organizations ( id, name, short_name, initials, dept_label, est_year ),
  colleges ( id, slug, code, name, short_name ),
  venues ( id, name, details, capacity ),
  event_features ( id, title, body, icon_type, sort_order )
`;

/**
 * Fetch seat counts from the event_stats VIEW for a batch of event IDs.
 *
 * event_stats is a standard SQL VIEW — PostgREST does not expose foreign key metadata on
 * views for resource embedding, so we query it directly via .from().
 * Views in PostgreSQL do not accept RLS policies directly; permissions are governed by
 * table-level grants and the underlying base tables (unless defined WITH security_invoker = true).
 */
async function fetchStats(
  supabase: Awaited<ReturnType<typeof createClient>>,
  eventIds: string[]
): Promise<StatsMap> {
  if (eventIds.length === 0) return {};
  const { data, error } = await supabase
    .from("event_stats" as never)
    .select("event_id, registered_count, waitlist_count")
    .in("event_id" as never, eventIds as never);
  if (error) {
    console.warn("[fetchStats] event_stats query failed:", error.message);
    return {};
  }
  return Object.fromEntries(
    ((data ?? []) as Array<{ event_id: string; registered_count: number | null; waitlist_count: number | null }>).map((r) => [
      r.event_id,
      {
        registered_count: Number(r.registered_count ?? 0),
        waitlisted_count: Number(r.waitlist_count ?? 0),
      },
    ])
  ) as StatsMap;
}

export async function getEvents(options?: {
  q?: string;
  college?: string;
  limit?: number;
  offset?: number;
}): Promise<{ events: CampusEvent[]; hasMore: boolean; total: number }> {
  const supabase = await createClient();
  const limit = Math.min(Math.max(options?.limit ?? 24, 1), 100);
  const offset = Math.max(options?.offset ?? 0, 0);
  const q = (options?.q ?? "").trim().toLowerCase();
  const college = (options?.college ?? "").trim().toLowerCase();
  const nowIso = new Date().toISOString();

  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("approval", "approved")
    .not("status", "in", "(draft,suspended,cancelled,completed)")
    .or(`ends_at.gte.${nowIso},ends_at.is.null`)
    .order("starts_at", { ascending: true })
    .limit(250);

  if (error) {
    console.error("[getEvents]", error.message);
    return { events: [], hasMore: false, total: 0 };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const activeRows = (data ?? []).filter((r: any) => !isEventConcluded(r));

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const filteredRows = activeRows.filter((r: any) => {
    if (college && college !== "all" && (r.colleges?.slug ?? "").toLowerCase() !== college) {
      return false;
    }
    if (q) {
      const haystacks = [
        r.title,
        r.summary,
        r.organizations?.name,
        r.organizations?.short_name,
        r.organizations?.initials,
        r.venues?.name,
      ]
        .filter((v): v is string => typeof v === "string" && v.length > 0)
        .map((v) => v.toLowerCase());
      if (!haystacks.some((h) => h.includes(q))) {
        return false;
      }
    }
    return true;
  });

  const total = filteredRows.length;
  const pageRows = filteredRows.slice(offset, offset + limit);
  const hasMore = offset + pageRows.length < total;

  const ids = (pageRows as Array<{ id: string }>).map((r) => r.id);
  const stats = await fetchStats(supabase, ids);
  return {
    events: pageRows.map((r) => rowToCampusEvent(r, stats)),
    hasMore,
    total,
  };
}

export async function getEventBySlug(slug: string): Promise<EventDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("slug", slug)
    .eq("approval", "approved")
    .neq("status", "suspended")
    .single();

  if (error || !data) return null;
  const stats = await fetchStats(supabase, [(data as { id: string }).id]);
  return rowToEventDetail(data, stats);
}

export async function getFeaturedEvents(): Promise<FeaturedEvent[]> {
  const supabase = await createClient();
  const nowIso = new Date().toISOString();

  // Primary: explicitly featured events that are not past, cancelled, or suspended
  const { data: featured } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("approval", "approved")
    .not("status", "in", "(draft,suspended,cancelled,completed)")
    .or(`ends_at.gte.${nowIso},ends_at.is.null`)
    .eq("is_featured", true)
    .order("featured_rank", { ascending: true })
    .limit(10);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const activeFeatured = (featured ?? []).filter((r: any) => !isEventConcluded(r)).slice(0, 5);

  if (activeFeatured.length > 0) {
    const ids = (activeFeatured as Array<{ id: string }>).map((r) => r.id);
    const stats = await fetchStats(supabase, ids);
    return activeFeatured.map((row) => {
      const detail = rowToEventDetail(row, stats);
      return {
        id: detail.id,
        org: detail.orgDept,
        title: detail.title,
        date: detail.date,
        time: detail.time,
        venue: detail.venue,
        summary: detail.summary,
        seatsLeft: detail.seatsLeft,
        href: detail.href,
      };
    });
  }

  // Fallback: next 2 upcoming approved events
  const { data: fallback } = await supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("approval", "approved")
    .eq("status", "open")
    .or(`ends_at.gte.${nowIso},ends_at.is.null`)
    .order("starts_at", { ascending: true })
    .limit(6);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fallbackRows = (fallback ?? []).filter((r: any) => !isEventConcluded(r)).slice(0, 2);
  const ids = (fallbackRows as Array<{ id: string }>).map((r) => r.id);
  const stats = await fetchStats(supabase, ids);

  return fallbackRows.map((row) => {
    const detail = rowToEventDetail(row, stats);
    return {
      id: detail.id,
      org: detail.orgDept,
      title: detail.title,
      date: detail.date,
      time: detail.time,
      venue: detail.venue,
      summary: detail.summary,
      seatsLeft: detail.seatsLeft,
      href: detail.href,
    };
  });
}

export async function getAllEventSlugs(): Promise<string[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("events")
    .select("slug")
    .eq("approval", "approved")
    .neq("status", "suspended");
  return ((data ?? []) as Array<{ slug: string }>).map((r) => r.slug);
}
