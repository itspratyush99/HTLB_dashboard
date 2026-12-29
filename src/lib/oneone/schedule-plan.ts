/** Pure helpers for scheduling 1:1s by hand (single and bulk). */
import type { WhatsAppKind } from "./settings";

const istDay = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export type Prior = { id: string; outcome: string | null; start_at: string };

/**
 * Which WhatsApp goes out: a candidate whose last 1:1 was a No-show gets "rebooked" (linked to that
 * session, so analytics see it as a rebook); one who had a 1:1 before gets "rescheduled"; anyone else
 * "aligned" (their first 1:1).
 */
export function messageFor(prior: Prior[]): { kind: WhatsAppKind; rebookOf: string | null } {
  const last = [...prior].sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at))[0];
  if (!last) return { kind: "aligned", rebookOf: null };
  if (last.outcome === "no_show") return { kind: "rebooked", rebookOf: last.id };
  return { kind: "rescheduled", rebookOf: null };
}

/** Back-to-back assignment: each person takes the next free start that doesn't overlap the one before. */
export function assignTimes(free: string[], count: number, minutes: number, fromDay?: string | null): string[] {
  const out: string[] = [];
  let busyUntil = 0;
  for (const t of free) {
    if (out.length >= count) break;
    if (fromDay && istDay(t) < fromDay) continue;
    const ms = Date.parse(t);
    if (ms < busyUntil) continue;
    out.push(t);
    busyUntil = ms + minutes * 60_000;
  }
  return out;
}


/**
 * Bulk window: who gets which time. People with a time picked by hand keep it; everyone else takes the
 * next free start from `startFrom` on, back to back, never overlapping a hand-picked time.
 */
export function planTimes(
  free: string[],
  ids: string[],
  minutes: number,
  startFrom: string | null,
  picked: Record<string, string> = {},
): Record<string, string | null> {
  const len = minutes * 60_000;
  const taken = Object.values(picked).map((t) => Date.parse(t));
  const clashes = (ms: number) => taken.some((p) => ms < p + len && p < ms + len);
  const from = startFrom ? Date.parse(startFrom) : -Infinity;
  const pool = free.filter((t) => Date.parse(t) >= from && !clashes(Date.parse(t)));
  const rest = ids.filter((id) => !picked[id]);
  const auto = assignTimes(pool, rest.length, minutes);
  const out: Record<string, string | null> = {};
  let i = 0;
  for (const id of ids) out[id] = picked[id] ?? auto[i++] ?? null;
  return out;
}
