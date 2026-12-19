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
import { dayScheduleKeySet } from "@/lib/oneone/dayschedule";
import { sessionParams } from "@/lib/oneone/plan";
import { readOneOne, type OneOneSettings } from "@/lib/oneone/settings";
import { fetchSheetValues, sheetUrlSet } from "@/lib/oneone/sheet";
import { bookOne, loadContext, runSync, serviceClient, type SyncSummary } from "@/lib/oneone/sync";
import { importWindow } from "@/lib/oneone/import";
import { HOURS_KEY, readHours, type WorkingHours } from "@/lib/oneone/hours";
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
  if (input.outcome !== null) {
    // Not before the session has started (Undo is always allowed).
    const { data: s } = await supabase.from("one_one_sessions").select("start_at").eq("id", input.sessionId).maybeSingle();
    if (s && Date.parse(s.start_at) > Date.now()) return { ok: false, error: "This session hasn't started yet. Mark it once it has." };
  }
  const { data, error } = await supabase.rpc("set_one_one_outcome", { p_session: input.sessionId, p_outcome: input.outcome });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/one-one");
  return { ok: true, stage: (data as { stage: string }).stage };
}

/** Books a new session (next free slot) for someone who didn't turn up. */
export async function rebook(input: { sessionId: string }): Promise<{ ok: true; at: string; interviewer: string | null } | Fail> {
  if (!UUID.test(input.sessionId ?? "")) return { ok: false, error: "Invalid session." };
  if (!dayScheduleKeySet()) return { ok: false, error: "DAYSCHEDULE_API_KEY is missing in Vercel." };
  // Reading the session as the logged-in person proves they may see it (their own, or a team member).
  const supabase = await createClient();
  const { data: s } = await supabase
    .from("one_one_sessions")
    .select("id, candidate_id, role, candidate_name, email, phone, test_percentage, test_submitted_at, outcome")
    .eq("id", input.sessionId)
    .maybeSingle();
  if (!s) return { ok: false, error: "That session isn't yours or no longer exists." };
  if (!s.email) return { ok: false, error: "No email for this person: Day.Schedule needs one." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const { count } = await db
    .from("one_one_sessions")
    .select("id", { count: "exact", head: true })
    .eq("candidate_id", s.candidate_id)
    .eq("canceled", false)
    .is("outcome", null)
    .gt("start_at", new Date().toISOString());
  if (count) return { ok: false, error: "This person already has an upcoming session." };

  const ctx = await loadContext(db);
  const r = await bookOne(ctx, {
    candidateId: s.candidate_id as string,
    role: s.role as Role,
    name: s.candidate_name as string,
    email: s.email as string,
    phone: s.phone as string,
    percentage: (s.test_percentage as number | null) ?? null,
    submittedAt: (s.test_submitted_at as string | null) ?? null,
    rebookOf: s.id as string,
  });
  if (!r.ok) return { ok: false, error: r.error };
  revalidatePath("/one-one");
  return { ok: true, at: r.at.toISOString(), interviewer: r.interviewer };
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
    if (h.auto_book && !ds) return { ok: false, error: "Give the Day.Schedule host id before switching on automatic 1:1s." };
    const { error } = await supabase.from("interviewers").update({ dayschedule_user_id: ds, profile_id: h.profile_id, auto_book: !!h.auto_book }).eq("id", h.id);
    if (error) return { ok: false, error: error.message };
  }
  revalidatePath("/settings");
  revalidatePath("/one-one");
  return { ok: true };
}

/** Sends the role's 1:1 template to one number, with sample values (tomorrow 11 AM, a sample link). */
export async function sendOneOneTest(input: { role: Role; mobile: string; rebook?: boolean }): Promise<{ ok: true; to: string } | Fail> {
  const me = await fullMember();
  if (!me) return { ok: false, error: "Only full team members can send tests." };
  if (!aiSensyKeySet()) return { ok: false, error: "AISENSY_API_KEY is missing in Vercel." };
  const mobile = toIndianMobile(input.mobile ?? "");
  if (!mobile) return { ok: false, error: "Type a valid 10-digit Indian mobile number." };
  if (input.role !== "HOS" && input.role !== "ZBM") return { ok: false, error: "Unknown role." };
  const supabase = await createClient();
  const { data } = await supabase.from("app_settings").select("value").eq("key", "oneone").maybeSingle();
  const camp = readOneOne(data?.value).campaigns[input.role];
  const campaignName = input.rebook ? camp.rebookCampaign : camp.campaign;
  if (!campaignName) return { ok: false, error: "Save the AI Sensy campaign name first." };
  const start = new Date(Date.now() + 86_400_000);
  start.setUTCHours(5, 30, 0, 0); // 11:00 IST tomorrow
  const params = sessionParams(camp.params, { name: me.full_name, start, link: "https://zoom.us/j/0000000000", interviewer: "Parul", role: input.role });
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
  if (input.on && !iv.dayschedule_user_id) return { ok: false, error: `Add ${iv.name}'s Day.Schedule host id in Settings → 1:1 first.` };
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
export async function saveWorkingHours(input: WorkingHours): Promise<{ ok: true } | Fail> {
  const me = await getCurrentProfile();
  if (!me?.is_admin) return { ok: false, error: "Only admins can change working hours." };
  const supabase = await createClient();
  const { data: ivs } = await supabase.from("interviewers").select("id, name");
  const clean = readHours(input, (ivs ?? []) as { id: number; name: string }[]);
  const { error } = await supabase.from("app_settings").upsert({ key: HOURS_KEY, value: clean });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/one-one");
  return { ok: true };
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
