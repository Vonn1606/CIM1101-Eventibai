"use client";

import React, { useState, useMemo, useEffect, useTransition } from "react";
import { useRouter } from "next/navigation";
import EventsNavbar from "@/component/dashboard/events/eventsnavbar";
import FeaturedCarousel from "@/component/dashboard/featuredeventhero";
import EventGridCard from "@/component/dashboard/events/eventgridcard";
import SortSelect, { type SortOption } from "@/component/dashboard/events/sortselect";
import type { EventDetail, FeaturedEvent, CampusEvent } from "@/types/events";
import SiteFooter from "@/component/layout/site-footer";
import { DEPARTMENTS, type DepartmentId } from "@/lib/department";
import { isEventConcluded } from "@/lib/events";

interface EventsClientProps {
  initialEvents: (CampusEvent | EventDetail)[];
  featuredEvents?: FeaturedEvent[];
  initialQuery?: string;
  initialCollege?: string;
  initialLimit?: number;
  hasMore?: boolean;
  totalCount?: number;
}

export default function EventsClient({
  initialEvents,
  featuredEvents = [],
  initialQuery = "",
  initialCollege = "all",
  initialLimit = 24,
  hasMore = false,
  totalCount,
}: EventsClientProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [activeCollege, setActiveCollege] = useState<DepartmentId | "all">(
    (initialCollege as DepartmentId | "all") || "all"
  );
  const [sortOption, setSortOption] = useState<SortOption>("date");

  // Debounced URL sync for server-side search & college filter
  useEffect(() => {
    const trimmed = searchQuery.trim();
    const normInit = initialQuery.trim();
    if (trimmed === normInit && activeCollege === initialCollege) return;

    const timer = setTimeout(() => {
      const sp = new URLSearchParams();
      if (trimmed) sp.set("q", trimmed);
      if (activeCollege !== "all") sp.set("college", activeCollege);
      const qs = sp.toString();
      startTransition(() => {
        router.replace(qs ? `/events?${qs}` : "/events", { scroll: false });
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery, activeCollege, initialQuery, initialCollege, router]);

  // Filter and sort events (instant fast-path over loaded events + defensive concluded check)
  const filteredEvents = useMemo(() => {
    let list = initialEvents.filter((e) => !isEventConcluded(e));

    // Filter by search query
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          ("org" in e && typeof e.org === "string" && e.org.toLowerCase().includes(q)) ||
          ("orgName" in e && typeof e.orgName === "string" && e.orgName.toLowerCase().includes(q)) ||
          ("summary" in e && typeof e.summary === "string" && e.summary.toLowerCase().includes(q)) ||
          e.venue.toLowerCase().includes(q)
      );
    }

    // Filter by college slug (department field on CampusEvent)
    if (activeCollege !== "all") {
      list = list.filter((e) => {
        const dept = (e as CampusEvent).department;
        return dept === activeCollege;
      });
    }

    // Sort
    if (sortOption === "seats") {
      list.sort((a, b) => b.seatsLeft - a.seatsLeft);
    } else if (sortOption === "popular") {
      list.sort((a, b) => {
        const capA = ("totalCapacity" in a ? a.totalCapacity : 0) || 1;
        const capB = ("totalCapacity" in b ? b.totalCapacity : 0) || 1;
        const regA = ("registeredCount" in a ? a.registeredCount : 0) || 0;
        const regB = ("registeredCount" in b ? b.registeredCount : 0) || 0;
        return regB / capB - regA / capA;
      });
    }
    // default: date — already sorted by server

    return list;
  }, [initialEvents, searchQuery, activeCollege, sortOption]);

  return (
    <div className="min-h-screen bg-[#F9F9FC] flex flex-col justify-between">
      <div>
        <EventsNavbar searchQuery={searchQuery} onSearchChange={setSearchQuery} />

        <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 sm:px-6 pt-5 pb-16">
          {/* Featured Carousel Hero */}
          <FeaturedCarousel events={featuredEvents} />

          {/* Filter Pills */}
          <div className="flex flex-col gap-3 border-b border-neutral-200/60 pb-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400 mr-1">
                  College:
                </span>
                <button
                  type="button"
                  onClick={() => setActiveCollege("all")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                    activeCollege === "all"
                      ? "bg-[#6c0c28] text-white shadow-sm"
                      : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/60"
                  }`}
                >
                  All Colleges
                </button>
                {DEPARTMENTS.map((d) => (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setActiveCollege(d.value)}
                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition ${
                      activeCollege === d.value
                        ? "bg-[#6c0c28] text-white shadow-sm"
                        : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200/60"
                    }`}
                  >
                    {d.short}
                  </button>
                ))}
              </div>

              <SortSelect value={sortOption} onChange={setSortOption} />
            </div>
          </div>

          {/* Events Count and Results Header */}
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-extrabold text-neutral-900 tracking-tight">
              All Campus Events
            </h1>
            <span className="text-xs font-semibold text-neutral-500">
              {isPending
                ? "Searching..."
                : `Showing ${filteredEvents.length}${typeof totalCount === "number" && totalCount > filteredEvents.length ? ` of ${totalCount}` : ""} event${filteredEvents.length === 1 ? "" : "s"}`}
            </span>
          </div>

          {/* Grid of Events */}
          {filteredEvents.length > 0 ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {filteredEvents.map((evt) => (
                  <EventGridCard key={evt.id} event={evt as EventDetail} />
                ))}
              </div>
              {hasMore && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => {
                      const sp = new URLSearchParams();
                      if (searchQuery.trim()) sp.set("q", searchQuery.trim());
                      if (activeCollege !== "all") sp.set("college", activeCollege);
                      sp.set("limit", String(initialLimit + 24));
                      startTransition(() => {
                        router.replace(`/events?${sp.toString()}`, { scroll: false });
                      });
                    }}
                    className="px-5 py-2.5 rounded-xl bg-white border border-neutral-200 text-xs font-bold text-neutral-700 hover:bg-neutral-50 shadow-sm transition disabled:opacity-60"
                  >
                    {isPending ? "Loading..." : "Load More Events"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-neutral-200 bg-white p-12 text-center shadow-sm">
              <p className="text-base font-bold text-neutral-800">
                {searchQuery.trim()
                  ? `No events matched "${searchQuery.trim()}".`
                  : "No events matched your search or filter."}
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                Try clearing the search box or selecting &ldquo;All Colleges&rdquo;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setActiveCollege("all");
                }}
                className="mt-4 px-4 py-2 rounded-lg bg-[#6c0c28] text-white text-xs font-bold"
              >
                Reset Filters
              </button>
            </div>
          )}
        </main>
      </div>

      <SiteFooter />
    </div>
  );
}
