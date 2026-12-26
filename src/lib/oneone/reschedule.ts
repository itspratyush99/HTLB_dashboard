/**
 * Reschedule (release "Tulip"): moves one booked 1:1 to another time, on Day.Schedule and in the tracker
 * at once. The same Day.Schedule booking moves (same interviewer and Zoom link), so the old time is
 * free straight away and the session shows only at its new time. Day.Schedule emails the person, and
 * the "rescheduled" WhatsApp goes out right away (9 am – 9 pm; otherwise the next morning).
 */
import "server-only";
import type { Role } from "@/lib/naukri/types";
import { cancelBooking, dayScheduleKeySet, getAvailability, rescheduleBooking } from "./dayschedule";
import { busyFromSessions, inHouseAvailability } from "./slots";
import { createMeeting, deleteMeeting, moveMeeting, toCreds } from "./zoom";
import { fitsHours, hasHours } from "./hours";
import { istDate } from "./plan";
import type { WhatsAppKind } from "./settings";
import { logMove, updateSession } from "./session-db";
import { sendWaiting, type SyncContext, type SyncSummary } from "./sync";

export interface SessionToMove {
  id: string;
  candidate_id: string;
  candidate_name: string;
  role: Role;
  interviewer_id: number | null;
  dayschedule_booking_id: number | null;
  dayschedule_user_id: number | null;
  start_at: string;
  end_at: string | null;
  outcome: string | null;
  reschedule_count?: number | null;
  /** With 0025_zoom.sql. */
  provider?: "zoom" | "dayschedule" | null;
  zoom_meeting_id?: string | null;
}

export const SESSION_COLUMNS =
  "id, candidate_id, candidate_name, role, interviewer_id, dayschedule_booking_id, dayschedule_user_id, start_at, end_at, outcome, canceled";
/** Extra columns from later SQL files (read when they exist). */
export const SESSION_COLUMNS_NEW = "reschedule_count, provider, zoom_meeting_id";

const isZoom = (s: SessionToMove) => s.provider === "zoom" || !!s.zoom_meeting_id;

export const minutesOf = (s: { start_at: string; end_at: string | null }) =>
  s.end_at ? Math.max(5, Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 60_000)) : 10;

/** Never moved to a time less than this far away. */
const SOONEST_MIN = 30;

/**
 * Free times for this session's interviewer: free on Day.Schedule (so it accepts the move), inside the
 * tracker's working hours, at least 30 minutes away, over the next `days` days.
 */
export async function freeTimes(ctx: SyncContext, s: SessionToMove, days = 14, toInterviewer?: number | null): Promise<string[]> {
  const now = Date.now();
  const other = toInterviewer != null && toInterviewer !== s.interviewer_id;
  const who = other ? toInterviewer! : s.interviewer_id;
  const h = who !== null ? ctx.hours.hosts[String(who)] : undefined;
  const minutes = minutesOf(s);

  // Zoom (in-house), another interviewer, or a Day.Schedule session once Day.Schedule is gone:
  // the tracker's own calendar (working hours minus that interviewer's sessions).
  if (isZoom(s) || other || !dayScheduleKeySet() || ctx.settings.provider === "zoom") {
    if (who === null || !hasHours(h)) return [];
    if (other && !ctx.zoom.has(who)) return [];
    const { data } = await ctx.db
      .from("one_one_sessions")
      .select("id, interviewer_id, start_at, end_at")
      .eq("canceled", false)
      .eq("interviewer_id", who)
      .neq("id", s.id)
      .gte("start_at", `${istDate(new Date(now))}T00:00:00+05:30`);
    const rows = (data ?? []) as { interviewer_id: number | null; start_at: string; end_at: string | null }[];
    const avail = inHouseAvailability({
      hours: ctx.hours.hosts,
      interviewers: [who],
      busy: busyFromSessions(rows),
      from: new Date(now + SOONEST_MIN * 60_000),
      days,
      minutes,
    });
    return avail.slots.flatMap((d) => d.hours.map((x) => x.time)).filter((t) => Date.parse(t) !== Date.parse(s.start_at));
  }

  const host = Number(s.dayschedule_user_id) || Number(ctx.interviewers.find((i) => i.id === s.interviewer_id)?.dayschedule_user_id) || 0;
  if (!host) return [];
  const avail = await getAvailability(ctx.settings.resources[s.role], istDate(new Date(now)), istDate(new Date(now + days * 86_400_000)));
  const out = new Set<string>();
  for (const d of avail.slots ?? []) {
    for (const slot of d.hours ?? []) {
      const at = Date.parse(slot.time);
      if (!Number.isFinite(at) || at < now + SOONEST_MIN * 60_000) continue;
      if (slot.users && !slot.users.map(Number).includes(host)) continue;
      if (at === Date.parse(s.start_at)) continue;
      if (hasHours(h) && !fitsHours(h, new Date(at), minutes)) continue;
      out.add(new Date(at).toISOString());
    }
  }
  return [...out].sort();
}

export type MoveResult =
  | { ok: true; at: string; whatsapp: SyncSummary["whatsapp"] }
  | { ok: false; error: string };

/**
 * Moves the session to `start`. A pressed outcome (e.g. No-show) is cleared and the candidate goes back
 * to 1:1 Aligned with the interviewer. The WhatsApp of `kind` is sent now when it's daytime.
 */
export async function moveSession(
  ctx: SyncContext,
  s: SessionToMove,
  a: { start: string; reason: string; by: string | null; kind?: WhatsAppKind; sendNow?: boolean; toInterviewer?: number | null },
): Promise<MoveResult> {
  if (a.toInterviewer != null && a.toInterviewer !== s.interviewer_id) return moveToInterviewer(ctx, s, { ...a, toInterviewer: a.toInterviewer });
  // A Day.Schedule session once 1:1s are in-house (or Day.Schedule is gone): it becomes a Zoom meeting
  // in the same interviewer's Zoom (new link), and the Day.Schedule booking is cancelled quietly.
  if (!isZoom(s) && s.interviewer_id !== null && (ctx.settings.provider === "zoom" || !dayScheduleKeySet())) {
    return moveToInterviewer(ctx, s, { ...a, toInterviewer: s.interviewer_id });
  }
  const startMs = Date.parse(a.start);
  if (!Number.isFinite(startMs)) return { ok: false, error: "Choose a time." };
  if (startMs < Date.now() + 5 * 60_000) return { ok: false, error: "Choose a time in the future." };
  const minutes = minutesOf(s);
  const end = new Date(startMs + minutes * 60_000).toISOString();
  if (isZoom(s)) {
    // Same Zoom meeting, same link: only the time changes (it shows moved in the interviewer's Zoom).
    const conn = s.interviewer_id !== null ? ctx.zoom.get(s.interviewer_id) : undefined;
    if (!conn || !s.zoom_meeting_id) return { ok: false, error: "This interviewer's Zoom isn't attached any more (Settings → Zoom)." };
    // Nobody else of this interviewer at that time.
    const { data: clash } = await ctx.db
      .from("one_one_sessions")
      .select("id")
      .eq("canceled", false)
      .eq("interviewer_id", s.interviewer_id!)
      .neq("id", s.id)
      .lt("start_at", end)
      .gt("end_at", new Date(startMs).toISOString())
      .limit(1);
    if (clash?.length) return { ok: false, error: "That time was just taken. Pick another one." };
    try {
      await moveMeeting(toCreds(conn), s.zoom_meeting_id, { start: new Date(startMs), minutes });
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  } else {
    if (!s.dayschedule_booking_id) return { ok: false, error: "This session has no booking to move." };
    try {
      await rescheduleBooking(Number(s.dayschedule_booking_id), { start: new Date(startMs).toISOString(), end, reason: a.reason });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      return { ok: false, error: /taken|not available|unavailable|another slot/i.test(msg) ? `Day.Schedule says that time isn't free any more. Pick another one. (${msg})` : msg };
    }
  }

  const nowIso = new Date().toISOString();
  const error = await updateSession(ctx.db, s.id, {
    start_at: new Date(startMs).toISOString(),
    end_at: end,
    outcome: null,
    outcome_by: null,
    outcome_at: null,
    canceled: false,
    rescheduled_at: nowIso,
    rescheduled_by: a.by,
    reschedule_count: (Number(s.reschedule_count) || 0) + 1,
    whatsapp_status: "waiting",
    whatsapp_kind: a.kind ?? "rescheduled",
    whatsapp_sent_at: null,
    whatsapp_error: null,
    updated_at: nowIso,
  });
  if (error) return { ok: false, error: `Moved on Day.Schedule, but the tracker didn't save it: ${error}. Press Sync now.` };
  await logMove(ctx.db, {
    session_id: s.id,
    candidate_id: s.candidate_id,
    role: s.role ?? null,
    from_interviewer_id: s.interviewer_id,
    to_interviewer_id: s.interviewer_id,
    from_start: s.start_at,
    to_start: new Date(startMs).toISOString(),
    from_outcome: s.outcome ?? null,
    moved_by: a.by,
  });

  // The candidate: back to 1:1 Aligned if a button had moved them on, and the new interview time.
  if (s.outcome && ctx.alignedStageId) {
    await ctx.db.rpc("move_candidates", { p_ids: [s.candidate_id], p_stage_id: ctx.alignedStageId, p_interviewer_id: s.interviewer_id });
  }
  await ctx.db.from("candidates").update({ interview_at: new Date(startMs).toISOString() }).eq("id", s.candidate_id);

  const whatsapp = a.sendNow === false ? { sent: 0, failed: 0, waiting: 1 } : await sendWaiting({ ...ctx, now: new Date() }, Date.now() + 15_000, [s.id]);
  return { ok: true, at: new Date(startMs).toISOString(), whatsapp };
}

/**
 * Admins: the session moves to someone else in the team, at the chosen time. A new Zoom meeting is
 * made in the new interviewer's Zoom (new link) and the old one removed: the old Zoom meeting is
 * deleted, or the old Day.Schedule booking cancelled quietly (the WhatsApp tells the person).
 */
async function moveToInterviewer(
  ctx: SyncContext,
  s: SessionToMove,
  a: { start: string; by: string | null; kind?: WhatsAppKind; sendNow?: boolean; toInterviewer: number },
): Promise<MoveResult> {
  const startMs = Date.parse(a.start);
  if (!Number.isFinite(startMs)) return { ok: false, error: "Choose a time." };
  if (startMs < Date.now() + 5 * 60_000) return { ok: false, error: "Choose a time in the future." };
  const iv = ctx.interviewers.find((i) => i.id === a.toInterviewer);
  const conn = ctx.zoom.get(a.toInterviewer);
  if (!iv || !conn) return { ok: false, error: `${iv?.name ?? "That interviewer"} hasn't attached Zoom yet (Settings → Zoom).` };
  const minutes = minutesOf(s);
  const end = new Date(startMs + minutes * 60_000).toISOString();
  const { data: clash } = await ctx.db
    .from("one_one_sessions")
    .select("id")
    .eq("canceled", false)
    .eq("interviewer_id", iv.id)
    .neq("id", s.id)
    .lt("start_at", end)
    .gt("end_at", new Date(startMs).toISOString())
    .limit(1);
  if (clash?.length) return { ok: false, error: `${iv.name} already has a session then. Pick another time.` };

  let meeting;
  try {
    meeting = await createMeeting(toCreds(conn), { topic: `HTLB ${s.role} 1:1 · ${s.candidate_name}`, start: new Date(startMs), minutes });
  } catch (e) {
    return { ok: false, error: `${iv.name}'s Zoom: ${e instanceof Error ? e.message : String(e)}` };
  }

  // The old meeting / booking goes (best effort: the session has already moved either way).
  const oldConn = s.interviewer_id !== null ? ctx.zoom.get(s.interviewer_id) : undefined;
  if (s.zoom_meeting_id && oldConn) await deleteMeeting(toCreds(oldConn), s.zoom_meeting_id).catch(() => undefined);
  if (!s.zoom_meeting_id && s.dayschedule_booking_id && dayScheduleKeySet()) {
    await cancelBooking(Number(s.dayschedule_booking_id), `Moved to ${iv.name} by the HTLB team.`, false).catch(() => undefined);
  }

  const nowIso = new Date().toISOString();
  const error = await updateSession(ctx.db, s.id, {
    interviewer_id: iv.id,
    provider: "zoom",
    zoom_meeting_id: String(meeting.id),
    join_url: meeting.join_url,
    dayschedule_booking_id: null,
    dayschedule_user_id: null,
    start_at: new Date(startMs).toISOString(),
    end_at: end,
    outcome: null,
    outcome_by: null,
    outcome_at: null,
    canceled: false,
    rescheduled_at: nowIso,
    rescheduled_by: a.by,
    reschedule_count: (Number(s.reschedule_count) || 0) + 1,
    whatsapp_status: "waiting",
    whatsapp_kind: a.kind ?? "rescheduled",
    whatsapp_sent_at: null,
    whatsapp_error: null,
    reminder_for: null,
    updated_at: nowIso,
  });
  if (error) {
    await deleteMeeting(toCreds(conn), String(meeting.id)).catch(() => undefined);
    return { ok: false, error: `Not saved: ${error}` };
  }
  await logMove(ctx.db, {
    session_id: s.id,
    candidate_id: s.candidate_id,
    role: s.role ?? null,
    from_interviewer_id: s.interviewer_id,
    to_interviewer_id: iv.id,
    from_start: s.start_at,
    to_start: new Date(startMs).toISOString(),
    from_outcome: s.outcome ?? null,
    moved_by: a.by,
  });
  // The candidate: 1:1 Aligned with the new interviewer, at the new time.
  if (ctx.alignedStageId) await ctx.db.rpc("move_candidates", { p_ids: [s.candidate_id], p_stage_id: ctx.alignedStageId, p_interviewer_id: iv.id });
  await ctx.db.from("candidates").update({ interview_at: new Date(startMs).toISOString() }).eq("id", s.candidate_id);

  const whatsapp = a.sendNow === false ? { sent: 0, failed: 0, waiting: 1 } : await sendWaiting({ ...ctx, now: new Date() }, Date.now() + 15_000, [s.id]);
  return { ok: true, at: new Date(startMs).toISOString(), whatsapp };
}
