import type { Metadata } from "next";
import { getEvents, getFeaturedEvents } from "@/lib/db/events";
import EventsClient from "./events-client";

export const metadata: Metadata = {
  title: "Eventify - Dashboard",
  description: "Browse and discover upcoming campus talks, concerts, sports, and student activities.",
};

const PAGE_SIZE = 24;

export default async function EventsPage({
  searchParams,
}: {
  searchParams?: Promise<{ q?: string; college?: string; limit?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const q = params.q ?? "";
  const college = params.college ?? "all";
  const parsedLimit = Number(params.limit ?? PAGE_SIZE);
  const limit = Number.isFinite(parsedLimit) && parsedLimit >= PAGE_SIZE ? Math.min(parsedLimit, 96) : PAGE_SIZE;

  const [{ events, hasMore, total }, featuredEvents] = await Promise.all([
    getEvents({ q, college, limit, offset: 0 }),
    getFeaturedEvents(),
  ]);

  return (
    <EventsClient
      initialEvents={events}
      featuredEvents={featuredEvents}
      initialQuery={q}
      initialCollege={college}
      initialLimit={limit}
      hasMore={hasMore}
      totalCount={total}
    />
  );
}
