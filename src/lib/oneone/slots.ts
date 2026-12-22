/**
 * In-house free times (release "Violet"): with Zoom there's no Day.Schedule calendar, so the tracker
 * works out each interviewer's free starts itself, from their working hours (breaks and date
 * exceptions included) minus every session they already have. Pure: tested on its own.
 *
 * The result has the same shape Day.Schedule's availability had, with interviewer ids as "users",
 * so pickSlot() shares sessions between interviewers exactly as before.
 */
import { fitsHours, hoursOn, istParts, toMin, type HostHours } from "./hours";
import type { Availability } from "./plan";

const DAY = 86_400_000;

export type BusyMap = Map<number, { start: number; end: number }[]>;

/** Midnight IST of the IST day `d` falls on. */
const istMidnight = (d: Date) => {
  const { date } = istParts(d);
  return Date.parse(`${date}T00:00:00+05:30`);
};

export function inHouseAvailability(a: {
  hours: Record<string, HostHours | undefined>;
  interviewers: number[];
  busy: BusyMap;
  from: Date;
  days: number;
  minutes: number;
  /** Starts fall on this grid from the start of each working range (default 5 minutes). */
  step?: number;
}): Availability {
  const len = a.minutes * 60_000;
  const step = (a.step ?? 5) * 60_000;
  const byTime = new Map<number, number[]>();
  const first = istMidnight(a.from);
  for (let d = 0; d <= a.days; d++) {
    const midnight = first + d * DAY;
    const { date, weekday } = istParts(new Date(midnight + 12 * 3_600_000));
    for (const id of a.interviewers) {
      const h = a.hours[String(id)];
      if (!h) continue;
      const busy = a.busy.get(id) ?? [];
      for (const r of hoursOn(h, date, weekday)) {
        const last = midnight + toMin(r.to) * 60_000 - len;
        for (let t = midnight + toMin(r.from) * 60_000; t <= last; t += step) {
          if (t < a.from.getTime()) continue;
          if (!fitsHours(h, new Date(t), a.minutes)) continue; // breaks
          if (busy.some((b) => t < b.end && t + len > b.start)) continue;
          byTime.set(t, [...(byTime.get(t) ?? []), id]);
        }
      }
    }
  }
  const days = new Map<string, { time: string; users: number[] }[]>();
  for (const t of [...byTime.keys()].sort((x, y) => x - y)) {
    const date = istParts(new Date(t)).date;
    days.set(date, [...(days.get(date) ?? []), { time: new Date(t).toISOString(), users: byTime.get(t)! }]);
  }
  return { duration: a.minutes, slots: [...days.entries()].map(([date, hours]) => ({ date, hours })) };
}

/** Busy times per interviewer from tracker sessions (cancelled ones left out by the caller). */
export function busyFromSessions(rows: { interviewer_id: number | null; start_at: string; end_at: string | null }[], skipIds?: Set<string>, ids?: (string | undefined)[]): BusyMap {
  const busy: BusyMap = new Map();
  rows.forEach((s, i) => {
    if (s.interviewer_id === null) return;
    if (skipIds && ids?.[i] && skipIds.has(ids[i]!)) return;
    const start = Date.parse(s.start_at);
    const end = s.end_at ? Date.parse(s.end_at) : start + 10 * 60_000;
    busy.set(s.interviewer_id, [...(busy.get(s.interviewer_id) ?? []), { start, end }]);
  });
  return busy;
}
