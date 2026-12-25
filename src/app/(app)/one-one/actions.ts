"use server";

/**
 * 1:1 Aligned tab and Settings → 1:1 (release "Rose").
 * Outcome buttons run as the logged-in person (the database checks they're the session's interviewer or
 * a team member). Rebook and Sync now also need Day.Schedule, so they use the server's service key, but
 * only after the same check. Keys never reach the browser.
 */
import { revalidatePath } from "next/cache";
import { createClient, getCurrentProfile } from "@/lib/supabase/server";
import { toIndianMobile } from "@/lib/naukri/clean";
import type { Role } from "@/lib/naukri/types";
import { aiSensyKeySet, sendAiSensy } from "@/lib/whatsapp/aisensy";
import { campaignMedia, mediaUrlProblem } from "@/lib/whatsapp/campaigns";
import { dayScheduleKeySet, listSchedules, putSchedule } from "@/lib/oneone/dayschedule";
import { istDate, sessionParams } from "@/lib/oneone/plan";
import { readOneOne, type OneOneSettings, type WhatsAppKind } from "@/lib/oneone/settings";
import { fetchSheetValues, sheetUrlSet } from "@/lib/oneone/sheet";
import { bookOne, loadContext, runSync, sendWaiting, serviceClient, type SyncSummary } from "@/lib/oneone/sync";
import { importWindow, reconcileUpcoming } from "@/lib/oneone/import";
import { freeTimes, moveSession, SESSION_COLUMNS, SESSION_COLUMNS_NEW, type SessionToMove } from "@/lib/oneone/reschedule";
import { freeTimesFor, planBulk, scheduleOneOne, type PlanItem } from "@/lib/oneone/schedule";
import { hasHours, HOURS_KEY, readHours, toDayScheduleAvailability, type WorkingHours } from "@/lib/oneone/hours";
import { planRealign, runRealign, type RealignItem, type RealignResult } from "@/lib/oneone/realign";

type Fail = { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fullMember() {
  const me = await getCurrentProfile();
  return me && (me.is_admin || me.access === "full") ? me : null;
}

export async function setOutcome(input: { sessionId: string; outcome: "selected" | "rejected" | "no_show" | null }): Promise<{ ok: true; stage: string } | Fail> {
  if (!UUID.test(input.sessionId ?? "")) return { ok: false, error: "Invalid session." };
  if (input.outcome !== null && !["selected", "rejected", "no_show"].includes(input.outcome)) return { ok: false, error: "Unknown outcome." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_one_one_outcome", { p_session: input.sessionId, p_outcome: input.outcome });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/one-one");
  return { ok: true, stage: (data as { stage: string }).stage };
}

/**
 * The session as the logged-in person may see it (their own as interviewer, or any as a team member),
 * read again with the service key for the columns the move needs.
 */
async function sessionFor(sessionId: string) {
  if (!UUID.test(sessionId ?? "")) return { error: "Invalid session." } as const;
  const supabase = await createClient();
  const { data: seen } = await supabase.from("one_one_sessions").select("id").eq("id", sessionId).maybeSingle();
  if (!seen) return { error: "That session isn't yours or no longer exists." } as const;
  const db = serviceClient();
  if (!db) return { error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." } as const;
  let r = await db.from("one_one_sessions").select(`${SESSION_COLUMNS}, ${SESSION_COLUMNS_NEW}`).eq("id", sessionId).maybeSingle();
  if (r.error) r = await db.from("one_one_sessions").select(`${SESSION_COLUMNS}, reschedule_count`).eq("id", sessionId).maybeSingle();
  if (r.error) r = await db.from("one_one_sessions").select(SESSION_COLUMNS).eq("id", sessionId).maybeSingle();
  if (!r.data) return { error: "That session no longer exists." } as const;
  return { db, s: r.data as SessionToMove & { canceled: boolean } } as const;
}

/**
 * Free times this session can move to: its own interviewer by default; admins can pick anyone in the
 * team with Zoom attached (`interviewerId`). Admins also get that list of interviewers.
 */
export async function rescheduleOptions(input: { sessionId: string; interviewerId?: number | null }): Promise<
  { ok: true; times: string[]; current: string; interviewerId: number | null; team?: { id: number; name: string; zoom: boolean }[] } | Fail
> {
  const r = await sessionFor(input.sessionId);
  if ("error" in r) return { ok: false, error: r.error! };
  const me = await getCurrentProfile();
  const other = input.interviewerId != null && input.interviewerId !== r.s.interviewer_id;
  if (other && !me?.is_admin) return { ok: false, error: "Only admins can give a session to someone else." };
  try {
    const ctx = await loadContext(r.db);
    const team = me?.is_admin
      ? ctx.interviewers.filter((i) => i.is_active || i.id === r.s.interviewer_id).map((i) => ({ id: i.id, name: i.name, zoom: ctx.zoom.has(i.id) }))
      : undefined;
    const times = await freeTimes(ctx, r.s, 14, other ? Number(input.interviewerId) : null);
    return { ok: true, times, current: r.s.start_at, interviewerId: other ? Number(input.interviewerId) : r.s.interviewer_id, team };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Moves the session to the chosen time (same interviewer: same meeting and link) or, for admins, to
 * someone else in the team (a new meeting in their Zoom), and sends the "rescheduled" WhatsApp.
 */
export async function rescheduleSession(input: { sessionId: string; start: string; interviewerId?: number | null }): Promise<{ ok: true; at: string; whatsapp: SyncSummary["whatsapp"] } | Fail> {
  const r = await sessionFor(input.sessionId);
  if ("error" in r) return { ok: false, error: r.error! };
  if (r.s.canceled) return { ok: false, error: "This session was cancelled." };
  const me = await getCurrentProfile();
  const other = input.interviewerId != null && input.interviewerId !== r.s.interviewer_id;
  if (other && !me?.is_admin) return { ok: false, error: "Only admins can give a session to someone else." };
  const ctx = await loadContext(r.db);
  const res = await moveSession(ctx, r.s, {
    start: input.start,
    reason: "Your interview has been moved to a new time by the HTLB team.",
    by: me?.id ?? null,
    kind: "rescheduled",
    toInterviewer: other ? Number(input.interviewerId) : null,
  });
  revalidatePath("/one-one");
  return res;
}

/**
 * Someone didn't turn up (or can't make it): books them again.
 *   • Session still ahead: the same booking moves to the next free time (nothing is left behind).
 *   • Session over: a new booking at the next free time; the old one stays as history (it counts as a
 *     no-show) but no longer shows on the day list.
 * Either way the "rebooked" WhatsApp goes out.
 */
export async function rebook(input: { sessionId: string }): Promise<{ ok: true; at: string; interviewer: string | null } | Fail> {
  const r = await sessionFor(input.sessionId);
  if ("error" in r) return { ok: false, error: r.error! };
  const { db, s } = r;
  const me = await getCurrentProfile();
  const ctx = await loadContext(db);

  if (Date.parse(s.start_at) > Date.now() && !s.canceled) {
    const times = await freeTimes(ctx, s).catch(() => [] as string[]);
    const next = times.find((t) => Date.parse(t) >= Date.now() + ctx.settings.leadMinutes * 60_000) ?? times[0];
    if (!next) return { ok: false, error: "No free time for this interviewer in the next 2 weeks. Use Reschedule to pick one." };
    const res = await moveSession(ctx, s, { start: next, reason: "Your interview has been moved to a new time by the HTLB team.", by: me?.id ?? null, kind: "rebooked" });
    revalidatePath("/one-one");
    return res.ok ? { ok: true, at: res.at, interviewer: ctx.interviewers.find((i) => i.id === s.interviewer_id)?.name ?? null } : res;
  }

  const { data: full } = await db.from("one_one_sessions").select("email, phone, test_percentage, test_submitted_at").eq("id", s.id).maybeSingle();
  if (!full?.email && ctx.settings.provider === "dayschedule") return { ok: false, error: "No email for this person: Day.Schedule needs one." };
  const { count } = await db
    .from("one_one_sessions")
    .select("id", { count: "exact", head: true })
    .eq("candidate_id", s.candidate_id)
    .eq("canceled", false)
    .is("outcome", null)
    .gt("start_at", new Date().toISOString());
  if (count) return { ok: false, error: "This person already has an upcoming session." };
  const res = await bookOne(ctx, {
    candidateId: s.candidate_id,
    role: s.role as Role,
    name: s.candidate_name,
    email: (full?.email as string | null) ?? "",
    phone: (full?.phone as string | null) ?? "",
    percentage: (full?.test_percentage as number | null) ?? null,
    submittedAt: (full?.test_submitted_at as string | null) ?? null,
    rebookOf: s.id,
  });
  if (!res.ok) return { ok: false, error: res.error };
  // Send the "rebooked" WhatsApp now (daytime) instead of waiting for the next sync.
  const { data: fresh } = await db.from("one_one_sessions").select("id").eq("rebook_of", s.id).order("created_at", { ascending: false }).limit(1);
  if (fresh?.[0]) await sendWaiting({ ...ctx, now: new Date() }, Date.now() + 15_000, [fresh[0].id as string]);
  revalidatePath("/one-one");
  return { ok: true, at: res.at.toISOString(), interviewer: res.interviewer };
}

/**
 * Brings the tracker up to date with Day.Schedule (new, moved and cancelled sessions). The 1:1 tab calls
 * it when opened and every 2 minutes while open; answers how many sessions changed.
 */
export async function refreshFromDaySchedule(): Promise<{ ok: true; changed: number } | Fail> {
  const me = await getCurrentProfile();
  if (!me) return { ok: false, error: "Not signed in." };
  if (!dayScheduleKeySet()) return { ok: true, changed: 0 };
  const db = serviceClient();
  if (!db) return { ok: true, changed: 0 };
  // At most once a minute for the whole team (several open tabs don't each call Day.Schedule).
  const { data: last } = await db.from("app_settings").select("value").eq("key", "oneone_reconciled_at").maybeSingle();
  if (last?.value && Date.now() - Date.parse(String(last.value)) < 55_000) return { ok: true, changed: 0 };
  await db.from("app_settings").upsert({ key: "oneone_reconciled_at", value: new Date().toISOString() });
  try {
    const ctx = await loadContext(db);
    const r = await reconcileUpcoming(ctx, { deadline: Date.now() + 20_000 });
    const changed = r.added + r.updated + r.canceled;
    if (changed) revalidatePath("/one-one");
    return { ok: true, changed };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Runs the sync now (reads the sheet through the Apps Script when ONEONE_SHEET_URL is set). */
export async function syncNow(): Promise<{ ok: true; summary: SyncSummary } | Fail> {
  if (!(await fullMember())) return { ok: false, error: "Only full team members can run the sync." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  let values: unknown[][] | null = null;
  if (sheetUrlSet()) {
    try {
      values = await fetchSheetValues();
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
  const summary = await runSync(db, values, "button");
  revalidatePath("/one-one");
  return { ok: true, summary };
}

export async function saveOneOneSettings(input: OneOneSettings): Promise<{ ok: true } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can change the 1:1 settings." };
  const clean = readOneOne(input);
  for (const role of ["HOS", "ZBM"] as const) {
    const bad = mediaUrlProblem(clean.campaigns[role].mediaUrl);
    if (bad) return { ok: false, error: `The ${role} header image link ${bad}.` };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("app_settings").upsert({ key: "oneone", value: clean });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/settings");
  revalidatePath("/one-one");
  return { ok: true };
}

export async function saveHosts(input: { id: number; dayschedule_user_id: number | null; profile_id: string | null; auto_book: boolean }[]): Promise<{ ok: true } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can change this." };
  const supabase = await createClient();
  for (const h of input ?? []) {
    if (!Number.isInteger(h.id)) continue;
    const ds = h.dayschedule_user_id === null ? null : Math.round(Number(h.dayschedule_user_id));
    if (ds !== null && !(ds > 0)) return { ok: false, error: "A Day.Schedule host id must be a number." };
    if (h.profile_id !== null && !UUID.test(h.profile_id)) return { ok: false, error: "Invalid login." };
    // No Day.Schedule id needed any more: with Zoom in-house, someone ticked gets 1:1s once their Zoom
    // is attached (Settings → Zoom); with Day.Schedule, once they have a host id. Until then they're skipped.
    const { error } = await supabase.from("interviewers").update({ dayschedule_user_id: ds, profile_id: h.profile_id, auto_book: !!h.auto_book }).eq("id", h.id);
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/settings");
  revalidatePath("/one-one");
  return { ok: true };
}

/** Sends the role's 1:1 template to one number, with sample values (tomorrow 11 AM, a sample link). */
export async function sendOneOneTest(input: { role: Role; mobile: string; kind?: WhatsAppKind | "reminder" }): Promise<{ ok: true; to: string } | Fail> {
  const me = await fullMember();
  if (!me) return { ok: false, error: "Only full team members can send tests." };
  if (!aiSensyKeySet()) return { ok: false, error: "AISENSY_API_KEY is missing in Vercel." };
  const mobile = toIndianMobile(input.mobile ?? "");
  if (!mobile) return { ok: false, error: "Type a valid 10-digit Indian mobile number." };
  if (input.role !== "HOS" && input.role !== "ZBM") return { ok: false, error: "Unknown role." };
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("value").eq("key", "oneone").maybeSingle();
  const camp = readOneOne(data?.value).campaigns[input.role];
  const kind = input.kind === "rebooked" || input.kind === "rescheduled" || input.kind === "reminder" ? input.kind : "aligned";
  const campaignName = kind === "rebooked" ? camp.rebookCampaign : kind === "rescheduled" ? camp.rescheduleCampaign : kind === "reminder" ? camp.reminderCampaign : camp.campaign;
  if (!campaignName) return { ok: false, error: "Save the AI Sensy campaign name first." };
  const start = new Date(Date.now() + 86_400_000);
  start.setUTCHours(5, 30, 0, 0); // 11:00 IST tomorrow
  const params = sessionParams(kind === "reminder" ? camp.reminderParams : camp.params, { name: me.full_name, start, link: "https://zoom.us/j/0000000000", interviewer: "Parul", role: input.role });
  const r = await sendAiSensy({ campaignName, destination: `91${mobile}`, userName: me.full_name, templateParams: params, media: campaignMedia(camp), source: "HTLB Tracker test" });
  return r.ok ? { ok: true, to: `+91 ${mobile}` } : { ok: false, error: r.error };
}

/** Admins: switch automatic 1:1 bookings on or off for one interviewer. */
export async function setAutoBook(input: { id: number; on: boolean }): Promise<{ ok: true; name: string } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can change who gets automatic 1:1s." };
  if (!Number.isInteger(input.id)) return { ok: false, error: "Invalid interviewer." };
  const supabase = await createClient();
  const { data: iv } = await supabase.from("interviewers").select("name, dayschedule_user_id, is_active").eq("id", input.id).maybeSingle();
  if (!iv) return { ok: false, error: "That interviewer no longer exists." };
  // Anyone can be switched on; they only get new 1:1s once their Zoom is attached (Settings → Zoom),
  // or, while still on Day.Schedule, once they have a host id.
  if (input.on && !iv.is_active) return { ok: false, error: `${iv.name} is removed from the interviewers list.` };
  const { error } = await supabase.from("interviewers").update({ auto_book: !!input.on }).eq("id", input.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/one-one");
  revalidatePath("/settings");
  return { ok: true, name: iv.name as string };
}

/**
 * Admins: brings every 1:1 session on Day.Schedule between two dates into the tracker (history included).
 * Does one part per call (about 40 seconds); the page calls again with the offset until done.
 */
export async function importDayScheduleHistory(input: { from: string; to: string; offset: number }): Promise<
  { ok: true; done: boolean; offset: number; summary: { seen: number; added: number; updated: number; movedToAligned: number; notInTracker: { name: string; role: string | null; at: string }[]; errors: string[] } } | Fail
> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can import from Day.Schedule." };
  const DATE = /^\d{4}-\d{2}-\d{2}$/;
  if (!DATE.test(input.from ?? "") || !DATE.test(input.to ?? "") || input.from > input.to) return { ok: false, error: "Choose a valid date range." };
  if (!dayScheduleKeySet()) return { ok: false, error: "DAYSCHEDULE_API_KEY is missing in Vercel." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  try {
    const ctx = { ...(await loadContext(db)), importPast: true };
    const r = await importWindow(ctx, { start: input.from, end: input.to, offset: Math.max(0, Math.floor(input.offset || 0)), deadline: Date.now() + 40_000 });
    revalidatePath("/one-one");
    return { ok: true, done: r.done, offset: r.offset, summary: r.out };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Admins: when each interviewer takes 1:1s (weekly hours, breaks, date exceptions). */
export async function saveWorkingHours(input: WorkingHours): Promise<{ ok: true; dayschedule?: { updated: string[]; failed: string[] } } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can change working hours." };
  const supabase = await createClient();
  const { data: ivs } = await supabase.from("interviewers").select("id, name");
  const clean = readHours(input, (ivs ?? []) as { id: number; name: string }[]);
  const { error } = await supabase.from("app_settings").upsert({ key: HOURS_KEY, value: clean });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/one-one");
  const dayschedule = await pushHoursToDaySchedule(clean);
  return { ok: true, dayschedule };
}

/**
 * Writes each interviewer's hours (breaks cut out, date exceptions included) to their default schedule
 * on Day.Schedule, so Day.Schedule offers and accepts exactly the same times as the tracker.
 */
async function pushHoursToDaySchedule(hours: WorkingHours): Promise<{ updated: string[]; failed: string[] }> {
  const out = { updated: [] as string[], failed: [] as string[] };
  const db = serviceClient();
  if (!db || !dayScheduleKeySet()) return out;
  const { data: ivs } = await db.from("interviewers").select("id, name, dayschedule_user_id").not("dayschedule_user_id", "is", null);
  const today = istDate(new Date());
  for (const iv of ivs ?? []) {
    const h = hours.hosts[String(iv.id)];
    if (!hasHours(h)) continue; // no hours in the tracker: leave Day.Schedule as it is
    try {
      const list = await listSchedules(Number(iv.dayschedule_user_id));
      const sched = list.find((x) => x.is_default === true || x.is_default === 1) ?? list[0];
      if (!sched) throw new Error("no schedule on Day.Schedule");
      await putSchedule({ ...sched, availability: toDayScheduleAvailability(h, today) });
      out.updated.push(iv.name as string);
    } catch (e) {
      out.failed.push(`${iv.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return out;
}

/** Admins: booked sessions that are outside the working hours now, with where each would move. */
export async function previewRealign(): Promise<{ ok: true; items: RealignItem[] } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can move sessions." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  if (!dayScheduleKeySet()) return { ok: false, error: "DAYSCHEDULE_API_KEY is missing in Vercel." };
  try {
    const { items } = await planRealign(db);
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Admins: moves those sessions (or the chosen ones) to the next free time inside the hours. */
export async function moveOutsideSessions(input: { ids: string[] }): Promise<{ ok: true; result: RealignResult } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can move sessions." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  if (!dayScheduleKeySet()) return { ok: false, error: "DAYSCHEDULE_API_KEY is missing in Vercel." };
  const ids = (input.ids ?? []).filter((x) => UUID.test(x)).slice(0, 500);
  if (!ids.length) return { ok: false, error: "Nothing chosen." };
  try {
    const result = await runRealign(db, ids, Date.now() + 45_000);
    revalidatePath("/one-one");
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Schedule a 1:1 by hand (admins only): who can take it (interviewers with Zoom attached) and the free
 * times of the chosen one. Works for a candidate in any stage.
 */
export async function scheduleOptions(input: { candidateId: string; interviewerId?: number | null }): Promise<
  { ok: true; team: { id: number; name: string }[]; interviewerId: number | null; times: string[] } | Fail
> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can schedule a 1:1 by hand." };
  if (!UUID.test(input.candidateId ?? "")) return { ok: false, error: "Invalid candidate." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const ctx = await loadContext(db);
  const team = ctx.interviewers.filter((i) => i.is_active && ctx.zoom.has(i.id)).map((i) => ({ id: i.id, name: i.name }));
  const { data: cand } = await db.from("candidates").select("interviewer_id").eq("id", input.candidateId).maybeSingle();
  const pick = input.interviewerId ?? (team.find((t) => t.id === cand?.interviewer_id)?.id ?? team[0]?.id ?? null);
  if (pick === null) return { ok: true, team, interviewerId: null, times: [] };
  try {
    return { ok: true, team, interviewerId: pick, times: await freeTimesFor(ctx, pick) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function scheduleOneOneNow(input: { candidateId: string; interviewerId: number; start: string }): Promise<
  { ok: true; at: string; interviewer: string; kind: string; whatsapp: SyncSummary["whatsapp"] } | Fail
> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can schedule a 1:1 by hand." };
  if (!UUID.test(input.candidateId ?? "")) return { ok: false, error: "Invalid candidate." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const ctx = await loadContext(db);
  const r = await scheduleOneOne(ctx, input);
  revalidatePath("/one-one");
  return r;
}

/** Bulk Schedule 1:1s (admins): the plan for the selected people with one interviewer. Books nothing. */
export async function bulkSchedulePlan(input: { ids: string[]; interviewerId?: number | null; fromDay?: string | null }): Promise<
  { ok: true; team: { id: number; name: string }[]; interviewerId: number | null; items: PlanItem[] } | Fail
> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can schedule 1:1s by hand." };
  const ids = (input.ids ?? []).filter((id) => UUID.test(id));
  if (!ids.length) return { ok: false, error: "Select people first." };
  if (ids.length > 200) return { ok: false, error: "Up to 200 people at a time." };
  if (input.fromDay && !/^\d{4}-\d{2}-\d{2}$/.test(input.fromDay)) return { ok: false, error: "Invalid day." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const ctx = await loadContext(db);
  const team = ctx.interviewers.filter((i) => i.is_active && ctx.zoom.has(i.id)).map((i) => ({ id: i.id, name: i.name }));
  const pick = team.find((t) => t.id === input.interviewerId)?.id ?? team[0]?.id ?? null;
  if (pick === null) return { ok: true, team, interviewerId: null, items: [] };
  try {
    return { ok: true, team, interviewerId: pick, items: await planBulk(ctx, { ids, interviewerId: pick, fromDay: input.fromDay ?? null }) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
