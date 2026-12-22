/**
 * Automatic 1:1s (release "Rose"): the pure parts, so they can be unit-tested.
 *   • sheetToRoles(): the portal's Google Sheet (as a grid of text) → one test file per role.
 *   • planBookings(): who gets a 1:1 now.
 *   • pickSlot(): the next free Day.Schedule slot, sharing sessions between the hosts.
 *   • canSendNow() / sessionParams(): the WhatsApp side.
 */
import type { SheetData } from "@/lib/naukri/read";
import type { Role } from "@/lib/naukri/types";
import { firstName } from "@/lib/whatsapp/campaigns";
import type { FoundCandidate, TestRow } from "@/lib/test-results/parse";
import type { OneOneSettings } from "./settings";

export const IST = "Asia/Kolkata";

const norm = (h: string) => h.toLowerCase().replace(/\s+/g, " ").trim();

export interface SheetSplit {
  byRole: Record<Role, SheetData>;
  /** Email per 10-digit mobile (as typed in the sheet). */
  emails: Map<string, string>;
  deleted: number;
  noPosition: number;
}

/** "H.O.S" / "HOS" / "Head of State" → HOS; anything with ZBM → ZBM. */
export function positionRole(text: string | null | undefined): Role | null {
  const t = (text ?? "").toLowerCase();
  if (/zbm|zonal/.test(t)) return "ZBM";
  if (/h\.?\s*o\.?\s*s\b|^hos|head of/.test(t)) return "HOS";
  return null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
export const cleanEmail = (v: string | null | undefined) => {
  const e = (v ?? "").trim().toLowerCase();
  return EMAIL.test(e) ? e : null;
};

/**
 * Splits the sheet (first row = headers) by Position. Rows marked Deleted = Yes are dropped.
 * Mobile numbers are cleaned later by parseTestFile (no valid mobile = never added).
 */
export function sheetToRoles(values: unknown[][]): SheetSplit {
  const grid = (values ?? []).map((r) => (Array.isArray(r) ? r.map((c) => (c === null || c === undefined ? "" : String(c))) : []));
  const headers = (grid[0] ?? []).map((h) => h.trim());
  const idx = (tests: RegExp[]) => {
    for (const t of tests) {
      const i = headers.findIndex((h) => t.test(norm(h)));
      if (i >= 0) return i;
    }
    return -1;
  };
  const iPos = idx([/^position$/, /position|role|post/]);
  const iDel = idx([/^deleted$/, /deleted/]);
  const iEmail = idx([/^email$/, /e-?mail/]);
  const iMobile = idx([/^mobile( number)?$/, /mobile/, /phone/]);

  const out: SheetSplit = { byRole: { HOS: { headers, rows: [] }, ZBM: { headers, rows: [] } }, emails: new Map(), deleted: 0, noPosition: 0 };
  grid.slice(1).forEach((r, k) => {
    if (r.every((c) => !c.trim())) return;
    if (iDel >= 0 && /^(yes|y|true|1)$/i.test((r[iDel] ?? "").trim())) {
      out.deleted++;
      return;
    }
    const role = positionRole(iPos >= 0 ? r[iPos] : null);
    if (!role) {
      out.noPosition++;
      return;
    }
    const valuesByHeader: Record<string, string> = {};
    headers.forEach((h, i) => (valuesByHeader[h] = r[i] ?? ""));
    out.byRole[role].rows.push({ rowNumber: k + 2, values: valuesByHeader, links: {} });
    const email = iEmail >= 0 ? cleanEmail(r[iEmail]) : null;
    const digits = iMobile >= 0 ? (r[iMobile] ?? "").replace(/\D/g, "").slice(-10) : "";
    if (email && digits.length === 10) out.emails.set(digits, email);
  });
  return out;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/** "16 Dec 2026, 4:14 pm IST" (the portal's format) or an ISO time → Date. Null when unreadable. */
export function parseIstTime(text: string | null | undefined): Date | null {
  const t = (text ?? "").trim();
  if (!t) return null;
  const m = t.match(/^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month === undefined) return null;
    let h = Number(m[4]) % 12;
    if (m[7]?.toLowerCase() === "pm") h += 12;
    if (!m[7]) h = Number(m[4]);
    const utc = Date.UTC(Number(m[3]), month, Number(m[1]), h, Number(m[5]), Number(m[6] ?? 0)) - 330 * 60_000;
    return new Date(utc);
  }
  const d = Date.parse(t);
  return Number.isNaN(d) ? null : new Date(d);
}

export interface ExistingSession {
  candidate_id: string;
  canceled: boolean;
  email?: string | null;
  phone?: string | null;
}

export interface BookingPick {
  row: TestRow;
  candidate: FoundCandidate;
  email: string;
  submittedAt: Date;
}

/** Why someone who submitted the test has (or hasn't) got a 1:1: shown on the Test tab. */
export type AlignWhy =
  | "aligned" // has a 1:1 already
  | "booked" // booked in this run
  | "to_book" // will be booked (this run ran out of time or slots: next run)
  | "before_cutoff"
  | "below_mark"
  | "not_in_tracker"
  | "review" // waiting for an admin on the Review tab
  | "further_along" // already past "Test Cleared" (Selected, Rejected, …)
  | "no_email"
  | "no_slot"
  | "booking_off"
  | "error";

export interface BookingPlan {
  book: BookingPick[];
  /** Per mobile, for everyone who submitted. */
  why: Map<string, { w: AlignWhy; m?: string }>;
  noEmail: { name: string; phone: string; percentage: number | null }[];
  alreadyBooked: number;
  furtherAlong: number;
  belowMark: number;
  beforeSince: number;
  notInTracker: number;
}

/**
 * Who gets a 1:1 now: submitted, at or above the mark, after the cut-off, with an email, in the
 * tracker in this role, no session yet, and not already past "Test Cleared" (someone moved them on by
 * hand). Oldest submission first.
 */
export function planBookings(args: {
  rows: TestRow[];
  found: FoundCandidate[];
  role: Role;
  emails: Map<string, string>;
  sessions: ExistingSession[];
  settings: Pick<OneOneSettings, "minPercent" | "since">;
  /** Position of "JD and Assessment Test Cleared": people further along are left alone. */
  clearedPosition: number;
  /** Day.Schedule needs an email; in-house Zoom 1:1s don't (the WhatsApp carries the link). */
  needEmail?: boolean;
}): BookingPlan {
  const since = Date.parse(args.settings.since);
  const live = args.sessions.filter((s) => !s.canceled);
  const hasSession = new Set(live.map((s) => s.candidate_id));
  // The same person may have applied for both roles: one 1:1 is enough.
  const bookedEmails = new Set(live.map((s) => (s.email ?? "").toLowerCase()).filter(Boolean));
  const bookedPhones = new Set(live.map((s) => s.phone ?? "").filter(Boolean));
  const byPhone = new Map<string, FoundCandidate>();
  for (const c of args.found) if (c.role === args.role && !byPhone.has(c.primary_phone)) byPhone.set(c.primary_phone, c);

  const plan: BookingPlan = { book: [], why: new Map(), noEmail: [], alreadyBooked: 0, furtherAlong: 0, belowMark: 0, beforeSince: 0, notInTracker: 0 };
  for (const row of args.rows) {
    if (row.testStatus !== "submitted") continue;
    const why = (w: AlignWhy, m?: string) => plan.why.set(row.phone, m ? { w, m } : { w });
    const c = byPhone.get(row.phone);
    const email0 = args.emails.get(row.phone) ?? null;
    // Has a 1:1 already (whatever the date or score): that's "aligned".
    if ((c && hasSession.has(c.id)) || bookedPhones.has(row.phone) || (email0 && bookedEmails.has(email0.toLowerCase()))) {
      plan.alreadyBooked++;
      why("aligned");
      continue;
    }
    const when = parseIstTime(row.submittedAt);
    if (!when || when.getTime() <= since) {
      plan.beforeSince++;
      why("before_cutoff");
      continue;
    }
    if (row.percentage === null || row.percentage < args.settings.minPercent) {
      plan.belowMark++;
      why("below_mark", `${row.percentage ?? 0}%, under ${args.settings.minPercent}%`);
      continue;
    }
    if (!c) {
      plan.notInTracker++;
      why("not_in_tracker");
      continue;
    }
    if (c.stage_position > args.clearedPosition) {
      plan.furtherAlong++;
      why("further_along", c.stage_name);
      continue;
    }
    const email = email0 ?? "";
    if (!email && args.needEmail !== false) {
      plan.noEmail.push({ name: row.name ?? c.name, phone: row.phone, percentage: row.percentage });
      why("no_email");
      continue;
    }
    why("to_book");
    plan.book.push({ row, candidate: c, email, submittedAt: when });
  }
  plan.book.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
  return plan;
}

// ---- Slots ----------------------------------------------------------------------------------------

export interface Availability {
  /** Session length in minutes (Day.Schedule sends it with the slots). */
  duration?: number;
  slots: { date: string; hours: { time: string; available?: number; users?: number[] }[] }[];
}

export interface PickedSlot {
  start: Date;
  time: string; // as Day.Schedule wrote it
  userId: number;
}

/** "2026-12-17" in IST for a moment. */
export const istDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/**
 * The earliest free slot at or after notBefore. When both hosts are free, the one with fewer sessions
 * that day gets it (round robin). `taken` holds "time|user" already used in this run; `load` counts
 * sessions per "date|user" and is updated.
 */
export function pickSlot(
  avail: Availability,
  opts: {
    notBefore: Date;
    taken: Set<string>;
    load: Map<string, number>;
    hosts?: Set<number>;
    allowed?: (user: number, start: Date) => boolean;
    /** Session length: a host can't have two sessions overlapping (default 10 minutes). */
    minutes?: number;
  },
): PickedSlot | null {
  const len = (opts.minutes ?? 10) * 60_000;
  const busy = (at: number, u: number) => {
    for (const k of opts.taken) {
      const [t, user] = k.split("|").map(Number);
      if (user === u && Math.abs(t - at) < len) return true;
    }
    return false;
  };
  const hours = avail.slots
    .flatMap((d) => d.hours ?? [])
    .map((h) => ({ ...h, at: Date.parse(h.time) }))
    .filter((h) => Number.isFinite(h.at) && h.at >= opts.notBefore.getTime())
    .sort((a, b) => a.at - b.at);
  for (const h of hours) {
    const users = (h.users ?? []).filter(
      (u) => (!opts.hosts || opts.hosts.has(u)) && !busy(h.at, u) && (!opts.allowed || opts.allowed(u, new Date(h.at))),
    );
    if (!users.length) continue;
    const day = istDate(new Date(h.at));
    const pick = [...users].sort((a, b) => (opts.load.get(`${day}|${a}`) ?? 0) - (opts.load.get(`${day}|${b}`) ?? 0) || a - b)[0];
    opts.taken.add(`${h.at}|${pick}`);
    opts.load.set(`${day}|${pick}`, (opts.load.get(`${day}|${pick}`) ?? 0) + 1);
    return { start: new Date(h.at), time: h.time, userId: pick };
  }
  return null;
}

// ---- WhatsApp -------------------------------------------------------------------------------------

/** The hour (0–23) in India. */
export const istHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", hourCycle: "h23" }).format(d));

/** WhatsApps only go out in the day (default 9 am – 9 pm IST); the rest wait for the morning. */
export const canSendNow = (now: Date, s: Pick<OneOneSettings, "sendFromHour" | "sendToHour">) => {
  const h = istHour(now);
  return h >= s.sendFromHour && h < s.sendToHour;
};

export const fmtDate = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(d);
export const fmtDay = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "long" }).format(d);
/** "16 Dec 2026" */
export const fmtDateFull = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: IST, day: "numeric", month: "short", year: "numeric" }).format(d).replace("Sept", "Sep");
export const fmtTime = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(d).toUpperCase();

/** Fills the 1:1 template variables. Empty values become "-" (AI Sensy rejects blanks). */
export function sessionParams(params: string[], p: { name: string; start: Date; link: string | null; interviewer: string | null; role: string }): string[] {
  const values: Record<string, string> = {
    "{first_name}": firstName(p.name),
    "{name}": p.name.trim().replace(/\s+/g, " "),
    "{date}": fmtDate(p.start),
    "{date_full}": fmtDateFull(p.start),
    "{time_short}": fmtTime(p.start),
    "{day}": fmtDay(p.start),
    "{time}": `${fmtTime(p.start)} IST`,
    "{link}": p.link ?? "",
    "{interviewer}": p.interviewer ?? "",
    "{role}": p.role,
  };
  return params.map((t) => {
    const v = t.replace(/\{(first_name|name|date_full|date|day|time_short|time|link|interviewer|role)\}/g, (m) => values[m] ?? "").trim();
    return v || "-";
  });
}
