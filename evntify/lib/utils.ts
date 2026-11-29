/**
 * Extracts 1–2 uppercase initials from a full name.
 * Uses the first letter of the first and last word; handles single-word or empty names.
 */
export function getInitials(name?: string | null, fallback = "OR"): string {
  const cleaned = (name ?? "").trim().replace(/\s+/g, " ");
  if (!cleaned) return fallback;
  const parts = cleaned.split(" ");
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  const first = parts[0][0] ?? "";
  const last = parts[parts.length - 1][0] ?? "";
  return (first + last).toUpperCase() || fallback;
}
