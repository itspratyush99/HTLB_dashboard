/**
 * Schedule a 1:1 by hand (admins, release "Xeranthemum"): any HOS or ZBM candidate, in any stage
 * (Shortlisted, Test…, anything), with the interviewer and time the admin picks from that interviewer's
 * free times. A meeting is made in the interviewer's Zoom, the session shows on their 1:1 tab, the
 * candidate moves to 1:1 Aligned with that interviewer, and the "1:1 aligned" WhatsApp with the Zoom
 * link goes out (9 am – 9 pm; otherwise the next morning).
 */
import "server-only";
import type { Role } from "@/lib/naukri/types";
import { istDate } from "./plan";
import { insertSessions } from "./session-db";
import type { WhatsAppKind } from "./settings";
import { assignTimes, messageFor, type Prior } from "./schedule-plan";
import { busyFromSessions, inHouseAvailability } from "./slots";
import { sendWaiting, type SyncContext, type SyncSummary } from "./sync";
import { createMeeting, deleteMeeting, toCreds } from "./zoom";

const MINUTES = 10;
const SOONEST_MIN = 15;

/** Free starts for one interviewer over the next `days` days (working hours minus their sessions). */
export async function freeTimesFor(ctx: SyncContext, interviewerId: number, days = 14): Promise<string[]> {
  const now = Date.now();
  const { data } = await ctx.db
    .from("one_one_sessions")
    .select("interviewer_id, start_at, end_at")
    .eq("canceled", false)
    .eq("interviewer_id", interviewerId)
    .gte("start_at", `${istDate(new Date(now))}T00:00:00+05:30`);
  const rows = (data ?? []) as { interviewer_id: number | null; start_at: string; end_at: string | null }[];
  const avail = inHouseAvailability({
    hours: ctx.hours.hosts,
    interviewers: [interviewerId],
    busy: busyFromSessions(rows),
    from: new Date(now + SOONEST_MIN * 60_000),
    days,
    minutes: MINUTES,
  });
  return avail.slots.flatMap((d) => d.hours.map((h) => h.time));
}


const digits10 = (v: unknown) => String(v ?? "").replace(/\D/g, "").slice(-10);
const validMobile = (c: { primary_phone?: unknown; alternate_phone?: unknown }) =>
  [c.primary_phone, c.alternate_phone].map(digits10).find((p) => /^[6-9]\d{9}$/.test(p)) ?? "";
const istWhen = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

export type PlanItem = { id: string; name: string; role: string | null; start: string | null; kind: WhatsAppKind | null; skip: string | null };

/** Bulk: who gets which of the interviewer's free times (nothing is booked here). */
export async function planBulk(ctx: SyncContext, a: { ids: string[]; interviewerId: number; fromDay?: string | null }): Promise<PlanItem[]> {
  const ids = [...new Set(a.ids)].slice(0, 200);
  const { data: cands } = await ctx.db.from("candidates").select("id, name, role, primary_phone, alternate_phone").in("id", ids);
  const { data: sess } = await ctx.db
    .from("one_one_sessions")
    .select("id, candidate_id, outcome, start_at")
    .in("candidate_id", ids)
    .eq("canceled", false);
  const byCand = new Map<string, Prior[]>();
  for (const r of (sess ?? []) as (Prior & { candidate_id: string })[]) byCand.set(r.candidate_id, [...(byCand.get(r.candidate_id) ?? []), r]);
  const now = Date.now();

  const order = new Map(ids.map((id, i) => [id, i]));
  const rows = ((cands ?? []) as { id: string; name: string; role: string | null; primary_phone: string | null; alternate_phone: string | null }[]).sort(
    (x, y) => (order.get(x.id) ?? 0) - (order.get(y.id) ?? 0),
  );
  const items: PlanItem[] = rows.map((c) => {
    const prior = byCand.get(c.id) ?? [];
    const upcoming = prior.filter((p) => !p.outcome && Date.parse(p.start_at) > now).sort((x, y) => Date.parse(x.start_at) - Date.parse(y.start_at))[0];
    let skip: string | null = null;
    if (c.role !== "HOS" && c.role !== "ZBM") skip = "No role (HOS/ZBM)";
    else if (!validMobile(c)) skip = "No valid mobile";
    else if (upcoming) skip = `Already has a 1:1 on ${istWhen(upcoming.start_at)}`;
    return { id: c.id, name: c.name, role: c.role, start: null, kind: skip ? null : messageFor(prior).kind, skip };
  });

  const want = items.filter((i) => !i.skip);
  if (want.length) {
    const days = Math.min(45, 14 + Math.ceil(want.length / 10) * 2);
    const times = assignTimes(await freeTimesFor(ctx, a.interviewerId, days), want.length, MINUTES, a.fromDay);
    want.forEach((it, i) => {
      if (times[i]) it.start = times[i];
      else it.skip = `No free time left in the next ${days} days`;
    });
  }
  return items;
}

export type ScheduleResult =
  | { ok: true; at: string; interviewer: string; kind: WhatsAppKind; whatsapp: SyncSummary["whatsapp"] }
  | { ok: false; error: string };

export async function scheduleOneOne(ctx: SyncContext, a: { candidateId: string; interviewerId: number; start: string }): Promise<ScheduleResult> {
  const startMs = Date.parse(a.start);
  if (!Number.isFinite(startMs)) return { ok: false, error: "Choose a time." };
  if (startMs < Date.now() + 5 * 60_000) return { ok: false, error: "Choose a time in the future." };

  const { data: c } = await ctx.db.from("candidates").select("id, name, role, primary_phone, alternate_phone, email").eq("id", a.candidateId).maybeSingle();
  if (!c) return { ok: false, error: "Candidate not found." };
  const role = c.role as Role | null;
  if (role !== "HOS" && role !== "ZBM") return { ok: false, error: "Give this candidate a role (HOS or ZBM) first." };
  const phone = validMobile(c);
  if (!/^[6-9]\d{9}$/.test(phone)) return { ok: false, error: "This candidate has no valid mobile, so the WhatsApp with the link can't reach them." };

  const iv = ctx.interviewers.find((i) => i.id === Number(a.interviewerId));
  const conn = iv ? ctx.zoom.get(iv.id) : undefined;
  if (!iv || !conn) return { ok: false, error: `${iv?.name ?? "That interviewer"} hasn't attached Zoom yet (Settings → Zoom).` };

  // One upcoming 1:1 per person: an existing one is moved with Reschedule instead.
  const { data: priorRows } = await ctx.db.from("one_one_sessions").select("id, outcome, start_at").eq("candidate_id", c.id).eq("canceled", false);
  const prior = (priorRows ?? []) as Prior[];
  const upcoming = prior.filter((p) => !p.outcome && Date.parse(p.start_at) > Date.now()).sort((x, y) => Date.parse(x.start_at) - Date.parse(y.start_at))[0];
  if (upcoming) return { ok: false, error: `${c.name} already has a 1:1 on ${istWhen(upcoming.start_at)}. Use Reschedule on the 1:1 tab to change it.` };
  const msg = messageFor(prior);

  const end = new Date(startMs + MINUTES * 60_000).toISOString();
  const { data: clash } = await ctx.db
    .from("one_one_sessions")
    .select("id")
    .eq("canceled", false)
    .eq("interviewer_id", iv.id)
    .lt("start_at", end)
    .gt("end_at", new Date(startMs).toISOString())
    .limit(1);
  if (clash?.length) return { ok: false, error: `${iv.name} already has a session then. Pick another time.` };

  let meeting;
  try {
    meeting = await createMeeting(toCreds(conn), { topic: `HTLB ${role} 1:1 · ${c.name}`, start: new Date(startMs), minutes: MINUTES });
  } catch (e) {
    return { ok: false, error: `${iv.name}'s Zoom: ${e instanceof Error ? e.message : String(e)}` };
  }

  // The latest test score, if they took the test (shown on the 1:1 tab).
  const { data: snap } = await ctx.db.from("one_one_sessions").select("test_percentage, test_submitted_at").eq("candidate_id", c.id).not("test_percentage", "is", null).order("created_at", { ascending: false }).limit(1);

  const insertError = await insertSessions(ctx.db, [
    {
      candidate_id: c.id,
      role,
      candidate_name: c.name,
      email: c.email || null,
      phone,
      interviewer_id: iv.id,
      provider: "zoom",
      zoom_meeting_id: String(meeting.id),
      start_at: new Date(startMs).toISOString(),
      end_at: end,
      join_url: meeting.join_url,
      source: msg.rebookOf ? "rebook" : "auto",
      rebook_of: msg.rebookOf,
      test_percentage: snap?.[0]?.test_percentage ?? null,
      test_submitted_at: snap?.[0]?.test_submitted_at ?? null,
      whatsapp_status: "waiting",
      whatsapp_kind: msg.kind,
    },
  ]);
  if (insertError) {
    await deleteMeeting(toCreds(conn), String(meeting.id)).catch(() => undefined);
    return { ok: false, error: `Not saved: ${insertError}` };
  }
  await ctx.db.from("zoom_connections").update({ last_ok_at: new Date().toISOString(), last_error: null }).eq("interviewer_id", iv.id);

  // The candidate: 1:1 Aligned with this interviewer, whatever stage they were in.
  if (ctx.alignedStageId) await ctx.db.rpc("move_candidates", { p_ids: [c.id], p_stage_id: ctx.alignedStageId, p_interviewer_id: iv.id });
  // A second 1:1 (after a no-show or any earlier one) also gets the Rescheduled mark on 1:1 Aligned.
  await ctx.db
    .from("candidates")
    .update(msg.kind === "aligned" ? { interview_at: new Date(startMs).toISOString() } : { interview_at: new Date(startMs).toISOString(), rescheduled: true })
    .eq("id", c.id);

  const { data: row } = await ctx.db.from("one_one_sessions").select("id").eq("zoom_meeting_id", String(meeting.id)).maybeSingle();
  const whatsapp = row ? await sendWaiting({ ...ctx, now: new Date() }, Date.now() + 15_000, [row.id as string]) : { sent: 0, failed: 0, waiting: 1 };
  return { ok: true, at: new Date(startMs).toISOString(), interviewer: iv.name, kind: msg.kind, whatsapp };
}
