/**
 * Reschedule (release "Tulip"): moves one booked 1:1 to another time, on Day.Schedule and in the tracker
 * at once. The same Day.Schedule booking moves (same interviewer and Zoom link), so the old time is
 * free straight away and the session shows only at its new time. Day.Schedule emails the person, and
 * the "rescheduled" WhatsApp goes out right away (9 am – 9 pm; otherwise the next morning).
 */
import "server-only";
import type { Role } from "@/lib/naukri/types";
import { getAvailability, rescheduleBooking } from "./dayschedule";
import { fitsHours, hasHours } from "./hours";
import { istDate } from "./plan";
import type { WhatsAppKind } from "./settings";
import { updateSession } from "./session-db";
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
}

export const SESSION_COLUMNS =
  "id, candidate_id, candidate_name, role, interviewer_id, dayschedule_booking_id, dayschedule_user_id, start_at, end_at, outcome, canceled";

export const minutesOf = (s: { start_at: string; end_at: string | null }) =>
  s.end_at ? Math.max(5, Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 60_000)) : 10;

/** Never moved to a time less than this far away. */
const SOONEST_MIN = 30;

/**
 * Free times for this session's interviewer: free on Day.Schedule (so it accepts the move), inside the
 * tracker's working hours, at least 30 minutes away, over the next `days` days.
 */
export async function freeTimes(ctx: SyncContext, s: SessionToMove, days = 14): Promise<string[]> {
  const host = Number(s.dayschedule_user_id) || Number(ctx.interviewers.find((i) => i.id === s.interviewer_id)?.dayschedule_user_id) || 0;
  if (!host) return [];
  const now = Date.now();
  const avail = await getAvailability(ctx.settings.resources[s.role], istDate(new Date(now)), istDate(new Date(now + days * 86_400_000)));
  const h = s.interviewer_id !== null ? ctx.hours.hosts[String(s.interviewer_id)] : undefined;
  const minutes = minutesOf(s);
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
  a: { start: string; reason: string; by: string | null; kind?: WhatsAppKind; sendNow?: boolean },
): Promise<MoveResult> {
  const startMs = Date.parse(a.start);
  if (!Number.isFinite(startMs)) return { ok: false, error: "Choose a time." };
  if (startMs < Date.now() + 5 * 60_000) return { ok: false, error: "Choose a time in the future." };
  if (!s.dayschedule_booking_id) return { ok: false, error: "This session has no Day.Schedule booking to move." };
  const minutes = minutesOf(s);
  const end = new Date(startMs + minutes * 60_000).toISOString();
  try {
    await rescheduleBooking(Number(s.dayschedule_booking_id), { start: new Date(startMs).toISOString(), end, reason: a.reason });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, error: /taken|not available|unavailable|another slot/i.test(msg) ? `Day.Schedule says that time isn't free any more. Pick another one. (${msg})` : msg };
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

  // The candidate: back to 1:1 Aligned if a button had moved them on, and the new interview time.
  if (s.outcome && ctx.alignedStageId) {
    await ctx.db.rpc("move_candidates", { p_ids: [s.candidate_id], p_stage_id: ctx.alignedStageId, p_interviewer_id: s.interviewer_id });
  }
  await ctx.db.from("candidates").update({ interview_at: new Date(startMs).toISOString() }).eq("id", s.candidate_id);

  const whatsapp = a.sendNow === false ? { sent: 0, failed: 0, waiting: 1 } : await sendWaiting({ ...ctx, now: new Date() }, Date.now() + 15_000, [s.id]);
  return { ok: true, at: new Date(startMs).toISOString(), whatsapp };
}
