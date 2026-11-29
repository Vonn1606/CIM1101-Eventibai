export interface GoogleCalendarEventInput {
  title: string;
  startsAt?: string | null;
  endsAt?: string | null;
  location?: string | null;
  details?: string | null;
}

function toGoogleCalendarUtcStamp(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

/**
 * Builds a pre-filled Google Calendar event creation URL with Asia/Manila timezone.
 * Falls back to `startsAt + 2 hours` when `endsAt` is omitted or invalid.
 */
export function buildGoogleCalendarUrl({
  title,
  startsAt,
  endsAt,
  location,
  details,
}: GoogleCalendarEventInput): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    ctz: "Asia/Manila",
  });

  if (startsAt) {
    const start = new Date(startsAt);
    if (!Number.isNaN(start.getTime())) {
      const parsedEnd = endsAt ? new Date(endsAt) : null;
      const end =
        parsedEnd && !Number.isNaN(parsedEnd.getTime()) && parsedEnd.getTime() > start.getTime()
          ? parsedEnd
          : new Date(start.getTime() + 2 * 60 * 60 * 1000);
      params.set("dates", `${toGoogleCalendarUtcStamp(start)}/${toGoogleCalendarUtcStamp(end)}`);
    }
  }

  if (details) {
    params.set("details", details);
  }
  if (location) {
    params.set("location", location);
  }

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
