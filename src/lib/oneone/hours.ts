/**
 * Working hours for automatic 1:1s (release "Rose"): when each interviewer takes sessions.
 * Saved in app_settings under "oneone_hours"; admins edit it on the 1:1 Aligned tab.
 *   • Weekly hours per interviewer (Mon–Sun), with breaks that apply every day.
 *   • Date exceptions: other hours on one date, or the whole day off.
 * Nobody is booked outside these hours; an interviewer with no hours gets no automatic bookings.
 * Day.Schedule's own availability still applies on top (a slot must be free there too).
 */

export interface Range {
  from: string; // "HH:MM", IST
  to: string;
}

export interface HostHours {
  /** 0 = Sunday … 6 = Saturday. Empty = no sessions that day. */
  days: Range[][];
  /** No session may touch these, any day. */
  breaks: Range[];
  /** "YYYY-MM-DD" → that day's hours instead (empty = day off). */
  dates: Record<string, Range[]>;
}

export interface WorkingHours {
  /** Keyed by interviewer id. */
  hosts: Record<string, HostHours>;
}

export const HOURS_KEY = "oneone_hours";
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const r = (from: string, to: string): Range => ({ from, to });
const LUNCH_BREAK = [r("15:00", "15:40")];

/** What the team uses (from Pratyush, 18 Dec 2026), until an admin changes it. Mondays off. */
export function defaultHours(name: string): HostHours {
  const n = name.toLowerCase();
  if (n.startsWith("pratyush") || n.startsWith("lakshay")) {
    const week = r("13:30", "17:00");
    return { days: [[r("13:00", "15:00")], [], [week], [week], [week], [week], [r("13:30", "14:30")]], breaks: LUNCH_BREAK, dates: {} };
  }
  if (n.startsWith("parul")) {
    const day = r("12:30", "17:00");
    return { days: [[day], [], [day], [day], [day], [day], [day]], breaks: LUNCH_BREAK, dates: {} };
  }
  return { days: [[], [], [], [], [], [], []], breaks: LUNCH_BREAK, dates: {} };
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));

function readRanges(v: unknown): Range[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => (x && typeof x === "object" ? (x as Record<string, unknown>) : {}))
    .map((x) => ({ from: String(x.from ?? ""), to: String(x.to ?? "") }))
    .filter((x) => HM.test(x.from) && HM.test(x.to) && toMin(x.to) > toMin(x.from))
    .slice(0, 8);
}

function readHost(v: unknown): HostHours | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const days = Array.from({ length: 7 }, (_, i) => readRanges(Array.isArray(o.days) ? o.days[i] : []));
  const dates: Record<string, Range[]> = {};
  if (o.dates && typeof o.dates === "object") {
    for (const [d, rs] of Object.entries(o.dates as Record<string, unknown>).slice(0, 120)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d)) dates[d] = readRanges(rs);
    }
  }
  return { days, breaks: readRanges(o.breaks), dates };
}

/** Saved hours, with the team's defaults for interviewers not saved yet. */
export function readHours(value: unknown, interviewers: { id: number; name: string }[]): WorkingHours {
  const saved = (value && typeof value === "object" ? (value as { hosts?: Record<string, unknown> }).hosts : null) ?? {};
  const hosts: Record<string, HostHours> = {};
  for (const iv of interviewers) hosts[String(iv.id)] = readHost(saved[String(iv.id)]) ?? defaultHours(iv.name);
  return { hosts };
}

/** "YYYY-MM-DD", weekday (0–6) and minutes since midnight, in India. */
export function istParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const date = `${get("year")}-${get("month")}-${get("day")}`;
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(get("weekday"));
  return { date, weekday, minute: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** That day's hours for one interviewer (a date exception wins over the weekly hours). */
export function hoursOn(h: HostHours, date: string, weekday: number): Range[] {
  return h.dates[date] ?? h.days[weekday] ?? [];
}

/** True when a session from `start` for `minutes` fits inside the hours and touches no break. */
export function fitsHours(h: HostHours | undefined, start: Date, minutes: number): boolean {
  if (!h) return false;
  const { date, weekday, minute } = istParts(start);
  const end = minute + Math.max(1, minutes);
  if (h.breaks.some((b) => minute < toMin(b.to) && end > toMin(b.from))) return false;
  return hoursOn(h, date, weekday).some((r) => minute >= toMin(r.from) && end <= toMin(r.to));
}

/** False for an interviewer with no hours at all (e.g. one who isn't on automatic 1:1s): their sessions aren't checked or moved. */
export function hasHours(h: HostHours | undefined): h is HostHours {
  return !!h && (h.days.some((d) => d.length > 0) || Object.values(h.dates).some((d) => d.length > 0));
}

const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** One day's ranges with the breaks cut out ("12:30–17:00" minus "15:00–15:40" → two ranges). */
export function minusBreaks(ranges: Range[], breaks: Range[]): Range[] {
  let out = ranges.map((x) => [toMin(x.from), toMin(x.to)] as [number, number]);
  for (const b of breaks) {
    const [bf, bt] = [toMin(b.from), toMin(b.to)];
    out = out.flatMap(([f, t]) => {
      if (bt <= f || bf >= t) return [[f, t] as [number, number]];
      const parts: [number, number][] = [];
      if (bf > f) parts.push([f, bf]);
      if (bt < t) parts.push([bt, t]);
      return parts;
    });
  }
  return out.filter(([f, t]) => t > f).sort((a, b) => a[0] - b[0]).map(([f, t]) => ({ from: hm(f), to: hm(t) }));
}

const DS_DAYS = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

/**
 * The tracker's hours as a Day.Schedule schedule: each weekday with the breaks cut out, plus the date
 * exceptions from `today` on. Day.Schedule then offers and accepts exactly the same times.
 */
export function toDayScheduleAvailability(h: HostHours, today: string) {
  const week = DS_DAYS.map((day, i) => {
    const times = minusBreaks(h.days[i] ?? [], h.breaks);
    return { day, is_available: times.length > 0, times: times.length ? times.map((t) => ({ start: t.from, end: t.to })) : [{ start: "09:00", end: "17:00" }] };
  });
  const dates = Object.entries(h.dates)
    .filter(([d]) => d >= today)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, rs]) => {
      const times = minusBreaks(rs, h.breaks);
      return { day, is_available: times.length > 0, times: times.length ? times.map((t) => ({ start: t.from, end: t.to })) : [{ start: "09:00", end: "17:00" }] };
    });
  return [...week, ...dates];
}
