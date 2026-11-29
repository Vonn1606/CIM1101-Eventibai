/**
 * lib/events.ts
 *
 * Shared client-safe utilities for event display.
 * All mock data and static arrays have been removed — data is now sourced
 * from Supabase via lib/db/events.ts and app/actions/.
 */

/** Minimum lead days required before an event start date */
export const MIN_LEAD_DAYS = 7;

/**
 * Single source of truth for whether an event has concluded.
 * An event is concluded if its status is 'completed'/'concluded', or if its
 * effective end time (`ends_at ?? starts_at + 2h`) is in the past.
 */
export function isEventConcluded(row: {
    status?: string | null;
    starts_at?: string | null;
    ends_at?: string | null;
    startsAt?: string | null;
    endsAt?: string | null;
}): boolean {
    const s = (row.status ?? "").toLowerCase();
    if (s === "completed" || s === "concluded") return true;

    const endsRaw = row.ends_at ?? row.endsAt ?? null;
    const startsRaw = row.starts_at ?? row.startsAt ?? null;
    const nowMs = Date.now();

    if (endsRaw) {
        const endsMs = new Date(endsRaw).getTime();
        if (!Number.isNaN(endsMs) && nowMs > endsMs) return true;
    } else if (startsRaw) {
        const startsMs = new Date(startsRaw).getTime();
        if (!Number.isNaN(startsMs) && nowMs > startsMs + 2 * 60 * 60 * 1000) return true;
    }

    return false;
}

/** Returns YYYY-MM-DD in Asia/Manila for today + `daysFromNow` */
export function getManilaFutureIsoDate(daysFromNow: number): string {
    const nowManila = new Date(
        new Date().toLocaleString("en-US", { timeZone: "Asia/Manila" })
    );
    nowManila.setDate(nowManila.getDate() + daysFromNow);
    const y = nowManila.getFullYear();
    const m = String(nowManila.getMonth() + 1).padStart(2, "0");
    const d = String(nowManila.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

/** Slot badge colour rule: >40 green, 11-40 amber, ≤10 red */
export function seatTone(seatsLeft: number) {
    if (seatsLeft > 40) return { dot: "#10B981", text: "#047857" };
    if (seatsLeft > 10) return { dot: "#F59E0B", text: "#B45309" };
    return { dot: "#F43F5E", text: "#BE123C" };
}

/** Format an ISO date string to a locale-friendly label (e.g. "Nov 2, 2026") */
export function formatEventDate(isoDate: string): string {
    const d = new Date(isoDate);
    if (isNaN(d.getTime())) return isoDate;
    return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
    });
}
