/**
 * Moving booked 1:1s that no longer fit the working hours (release "Rose").
 * When an admin changes the hours, sessions already booked outside them are listed on the 1:1 Aligned
 * tab; one click moves each to the same interviewer's next free time inside the hours. Day.Schedule
 * emails the person the new time (the Zoom link stays the same) and the 1:1 WhatsApp goes out again
 * with the new time (9 am – 9 pm). Sessions with an outcome, starting within 30 minutes, or of an
 * interviewer with no hours set (e.g. booked by hand for someone not on automatic 1:1s) are left alone.
 * Nobody is moved to a time less than 2 hours away.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayScheduleKeySet, listBookings, rescheduleBooking, type DsBooking } from "./dayschedule";
import { moveMeeting, toCreds } from "./zoom";
import { importBookings } from "./import";
import { fitsHours, hasHours, hoursOn, istParts, toMin, type HostHours, type WorkingHours } from "./hours";
import { istDate } from "./plan";
import { loadContext, sendWaiting } from "./sync";
import { updateSession } from "./session-db";

export interface RealignItem {
  sessionId: string;
  name: string;
  role: string;
  interviewerId: number;
  interviewer: string;
  from: string;
  /** New start (ISO), or null when there's no free time inside the hours in the next 3 weeks. */
  to: string | null;
  minutes: number;
}

const DAY = 86_400_000;
const LOOKAHEAD_DAYS = 21;

/** Midnight IST of the IST day `d` falls on, as a Date. */
const istMidnight = (d: Date) => new Date(`${istDate(d)}T00:00:00+05:30`);

/**
 * The first start inside the hours, after `after`, on a 10-minute grid from each range's start,
 * that touches no break and no busy time. Pure: tested on its own.
 */
export function nextFreeStart(h: HostHours | undefined, busy: { start: number; end: number }[], after: Date, minutes: number, days = LOOKAHEAD_DAYS): Date | null {
  if (!h) return null;
  const step = 10 * 60_000;
  const len = Math.max(1, minutes) * 60_000;
  const first = istMidnight(after).getTime();
  for (let d = 0; d <= days; d++) {
    const midnight = new Date(first + d * DAY);
    const { date, weekday } = istParts(new Date(midnight.getTime() + 12 * 3_600_000));
    for (const r of hoursOn(h, date, weekday)) {
      const lastStart = midnight.getTime() + toMin(r.to) * 60_000 - len;
      for (let t = midnight.getTime() + toMin(r.from) * 60_000; t <= lastStart; t += step) {
        if (t <= after.getTime()) continue;
        const start = new Date(t);
        if (!fitsHours(h, start, minutes)) continue;
        if (busy.some((b) => t < b.end && t + len > b.start)) continue;
        return start;
      }
    }
  }
  return null;
}

interface SessionRow {
  id: string;
  candidate_name: string;
  role: string;
  interviewer_id: number | null;
  dayschedule_user_id: number | null;
  dayschedule_booking_id: number | null;
  start_at: string;
  end_at: string | null;
  zoom_meeting_id?: string | null;
}

const minutesOf = (s: { start_at: string; end_at: string | null }) =>
  s.end_at ? Math.max(5, Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 60_000)) : 10;

type Busy = Map<number, { start: number; end: number }[]>;

async function upcomingRows(db: SupabaseClient, now: Date): Promise<SessionRow[]> {
  const cols = "id, candidate_name, role, interviewer_id, dayschedule_user_id, dayschedule_booking_id, start_at, end_at";
  const q = (c: string) => db.from("one_one_sessions").select(c).eq("canceled", false).is("outcome", null).gte("start_at", now.toISOString()).order("start_at").limit(1000);
  let r = await q(`${cols}, zoom_meeting_id`);
  if (r.error) r = await q(cols); // before 0025_zoom.sql
  if (r.error) throw new Error(r.error.message);
  return (r.data ?? []) as unknown as SessionRow[];
}

/**
 * Upcoming sessions outside the hours, each with the time it would move to. Reads Day.Schedule first:
 * sessions moved there (by hand or otherwise) get their real time in the tracker before anything is
 * judged, and every other booking of the host counts as busy, so nobody is double-booked.
 */
export async function planRealign(db: SupabaseClient, now = new Date()): Promise<{ items: RealignItem[]; hours: WorkingHours; busy: Busy; notBefore: Date }> {
  const ctx = await loadContext(db, now);
  // Never moved to a time less than 2 hours away (or the booking lead time, if longer).
  const notBefore = new Date(now.getTime() + Math.max(120, ctx.settings.leadMinutes || 0) * 60_000);
  const soonest = new Date(now.getTime() + 30 * 60_000);

  const ds: DsBooking[] = [];
  const end = istDate(new Date(now.getTime() + (LOOKAHEAD_DAYS + 1) * DAY));
  // Day.Schedule only while it's still connected (its older bookings finishing); Zoom sessions live in the tracker.
  for (let offset = 0; dayScheduleKeySet() && offset < 2000; offset += 100) {
    const page = await listBookings({ start: istDate(now), end, offset, limit: 100 });
    ds.push(...page);
    if (page.length < 100) break;
  }
  const dsById = new Map(ds.map((b) => [Number(b.booking_id), b]));

  // Bring the tracker up to date with Day.Schedule (times, cancellations) for its upcoming sessions.
  let rows = await upcomingRows(db, now);
  const stale = rows
    .map((r) => dsById.get(Number(r.dayschedule_booking_id)))
    .filter((b): b is DsBooking => !!b)
    .filter((b) => {
      const r = rows.find((x) => Number(x.dayschedule_booking_id) === Number(b.booking_id))!;
      return Date.parse(b.start_at) !== Date.parse(r.start_at) || /cancel/i.test(b.status ?? "");
    });
  if (stale.length) {
    await importBookings(ctx, stale);
    rows = await upcomingRows(db, now);
  }

  const outside = rows.filter((s) => {
    const h = s.interviewer_id !== null ? ctx.hours.hosts[String(s.interviewer_id)] : undefined;
    return hasHours(h) && Date.parse(s.start_at) > soonest.getTime() && !fitsHours(h, new Date(s.start_at), minutesOf(s));
  });
  const movingBookings = new Set(outside.map((s) => Number(s.dayschedule_booking_id)).filter(Boolean));
  const moving = new Set(outside.map((s) => s.id));

  // Busy times per interviewer: everything on Day.Schedule, plus tracker sessions not there (Zoom ones).
  const busy: Busy = new Map();
  const ivOfDsUser = (u: number) => ctx.interviewers.find((i) => Number(i.dayschedule_user_id) === u)?.id ?? null;
  const add = (iv: number | null | undefined, startIso: string, endIso: string | null | undefined, minutes = 10) => {
    if (!iv) return;
    const start = Date.parse(startIso);
    const stop = endIso ? Date.parse(endIso) : start + minutes * 60_000;
    busy.set(iv, [...(busy.get(iv) ?? []), { start, end: stop }]);
  };
  for (const b of ds) {
    if (/cancel/i.test(b.status ?? "") || movingBookings.has(Number(b.booking_id))) continue;
    add(ivOfDsUser(Number(b.user_id ?? b.host?.user_id)), b.start_at, b.end_at);
  }
  for (const s of rows) if (!moving.has(s.id) && !dsById.has(Number(s.dayschedule_booking_id))) add(s.interviewer_id, s.start_at, s.end_at);

  const items: RealignItem[] = [];
  for (const s of outside) {
    const iv = ctx.interviewers.find((i) => i.id === s.interviewer_id);
    const minutes = minutesOf(s);
    const list = busy.get(s.interviewer_id ?? 0) ?? [];
    const to = nextFreeStart(ctx.hours.hosts[String(s.interviewer_id)], list, notBefore, minutes);
    if (to && s.interviewer_id) busy.set(s.interviewer_id, [...list, { start: to.getTime(), end: to.getTime() + minutes * 60_000 }]);
    items.push({ sessionId: s.id, name: s.candidate_name, role: s.role, interviewerId: s.interviewer_id!, interviewer: iv?.name ?? "—", from: s.start_at, to: to?.toISOString() ?? null, minutes });
  }
  return { items, hours: ctx.hours, busy, notBefore };
}

export interface RealignResult {
  moved: { id: string; name: string; from: string; to: string; interviewer: string }[];
  failed: { id: string; name: string; error: string }[];
  noTime: string[];
  more: boolean;
  whatsapp: { sent: number; failed: number; waiting: number; held?: string };
}

/** Moves the listed sessions (all outside ones when `only` is empty), then sends the new-time WhatsApps. */
export async function runRealign(db: SupabaseClient, only: string[] | null, deadline: number, now = new Date()): Promise<RealignResult> {
  const { items, hours, busy, notBefore } = await planRealign(db, now);
  const pick = only?.length ? items.filter((i) => only.includes(i.sessionId)) : items;
  const out: RealignResult = { moved: [], failed: [], noTime: [], more: false, whatsapp: { sent: 0, failed: 0, waiting: 0 } };
  const ids = pick.map((p) => p.sessionId).concat("00000000-0000-0000-0000-000000000000");
  const sel = (c: string) => db.from("one_one_sessions").select(c).in("id", ids);
  let rr = await sel("id, dayschedule_booking_id, dayschedule_user_id, whatsapp_status, zoom_meeting_id");
  if (rr.error) rr = await sel("id, dayschedule_booking_id, dayschedule_user_id, whatsapp_status");
  const byId = new Map(((rr.data ?? []) as unknown as { id: string; dayschedule_booking_id: number | null; whatsapp_status: string; zoom_meeting_id?: string | null }[]).map((r) => [r.id, r]));
  const zoomCtx = await loadContext(db, now);

  for (const it of pick) {
    if (Date.now() > deadline) {
      out.more = true;
      break;
    }
    const row = byId.get(it.sessionId);
    const user = it.interviewerId;
    let to = it.to ? new Date(it.to) : null;
    let lastError = "";
    // Day.Schedule can refuse a time (taken, or outside its own calendar): try the next free one.
    for (let attempt = 0; to && attempt < 8; attempt++) {
      const end = new Date(to.getTime() + it.minutes * 60_000).toISOString();
      try {
        if (row?.zoom_meeting_id) {
          const conn = zoomCtx.zoom.get(it.interviewerId);
          if (!conn) throw new Error("This interviewer's Zoom isn't attached (Settings → Zoom).");
          await moveMeeting(toCreds(conn), row.zoom_meeting_id, { start: to, minutes: it.minutes });
        } else if (row?.dayschedule_booking_id) {
          await rescheduleBooking(Number(row.dayschedule_booking_id), { start: to.toISOString(), end, reason: "The interviewer isn't available at the earlier time; moved to the next free slot." });
        }
        lastError = "";
        break;
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
        if (!/taken|not available|unavailable|another slot/i.test(lastError)) break;
        busy.set(user, [...(busy.get(user) ?? []), { start: to.getTime(), end: to.getTime() + it.minutes * 60_000 }]);
        to = nextFreeStart(hours.hosts[String(it.interviewerId)], busy.get(user) ?? [], notBefore, it.minutes);
      }
    }
    if (!to) {
      if (lastError) out.failed.push({ id: it.sessionId, name: it.name, error: lastError });
      else out.noTime.push(it.name);
      continue;
    }
    if (lastError) {
      out.failed.push({ id: it.sessionId, name: it.name, error: lastError });
      continue;
    }
    const end = new Date(to.getTime() + it.minutes * 60_000).toISOString();
    busy.set(user, [...(busy.get(user) ?? []), { start: to.getTime(), end: Date.parse(end) }]);
    const nowIso = new Date().toISOString();
    // Day.Schedule has emailed the new time; the WhatsApp goes again with it (unless it was never wanted).
    const resend = row?.whatsapp_status !== "skipped";
    const error = await updateSession(db, it.sessionId, {
      start_at: to.toISOString(),
      end_at: end,
      updated_at: nowIso,
      rescheduled_at: nowIso,
      ...(resend ? { whatsapp_status: "waiting", whatsapp_kind: "rescheduled", whatsapp_sent_at: null, whatsapp_error: null } : {}),
    });
    if (error) out.failed.push({ id: it.sessionId, name: it.name, error: `Moved, but the tracker didn't save it: ${error}` });
    else out.moved.push({ id: it.sessionId, name: it.name, from: it.from, to: to.toISOString(), interviewer: it.interviewer });
  }
  if (out.moved.length && Date.now() < deadline) {
    const ctx = await loadContext(db, new Date());
    out.whatsapp = await sendWaiting(ctx, deadline, out.moved.map((m) => m.id));
  }
  return out;
}
