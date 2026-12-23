/**
 * A time as people type it, as "HH:MM": "9", "930", "9:30" and "09.30". Null when it isn't one; hours
 * go from 0 to 23.
 */
export function parseTime(text: string): string | null {
  const match = /^(\d{1,2})(?:\s*[:.,h]?\s*(\d{2}))?$/i.exec(text.trim());
  if (!match) return null;
  const [hours, minutes] = [Number(match[1]), Number(match[2] ?? 0)];
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
