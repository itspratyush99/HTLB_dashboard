/**
 * Automatic 1:1s (release "Rose"). Runs on the server with the Supabase service key, called every
 * 2 hours by the Apps Script on the portal's sheet (or by "Sync now"):
 *   1. Test results from the sheet → tracker (same rules as the Test-file upload; new people are added).
 *   2. Everyone newly at or above the mark gets the next free Day.Schedule slot, and moves to
 *      "1:1 Aligned" with that interviewer. Day.Schedule emails them the invite straight away.
 *   3. The "your 1:1 is aligned" WhatsApp goes out between 9 am and 9 pm; at night it waits.
 * Every step is safe to repeat: nobody is booked twice, nobody is messaged twice.
 */
import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Role } from "@/lib/naukri/types";
import { countTestRows, parseTestFile, planTestResults, type FoundCandidate, type TestRow } from "@/lib/test-results/parse";
import { applyTestResults, findByPhones, loadTestSettings } from "@/lib/test-results/apply";
import { aiSensyKeySet, sendAiSensy } from "@/lib/whatsapp/aisensy";
import { campaignMedia } from "@/lib/whatsapp/campaigns";
import { createBooking, dayScheduleKeySet, findBookingsByEmail, getAvailability, getBooking, hostOf, isOneOneBooking } from "./dayschedule";
import { canSendNow, istDate, pickSlot, planBookings, sessionParams, sheetToRoles, type AlignWhy, type Availability, type BookingPick, type ExistingSession } from "./plan";
import { identifyRows, type ContactCandidate, type Decision, type NameCandidate, type ReviewDraft } from "./identify";
import { campaignFor, KIND_LABEL, readOneOne, type OneOneSettings, type WhatsAppKind } from "./settings";
import { fitsHours, HOURS_KEY, readHours, type WorkingHours } from "./hours";
import { reconcileUpcoming, type ImportSummary } from "./import";
import { insertSessions } from "./session-db";
import { busyFromSessions, inHouseAvailability } from "./slots";
import { createMeeting, deleteMeeting, loadZoomConnections, toCreds, type ZoomConnectionRow, type ZoomMeeting } from "./zoom";
import { sendReminders } from "./reminders";

const ROLES: Role[] = ["HOS", "ZBM"];

export function serviceClient(): SupabaseClient | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) return null;
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export interface Interviewer {
  id: number;
  name: string;
  dayschedule_user_id: number | null;
  is_active: boolean;
  auto_book: boolean;
}

export interface SyncContext {
  db: SupabaseClient;
  settings: OneOneSettings;
  interviewers: Interviewer[];
  alignedStageId: number | null;
  /** Free slots per role, fetched once per run. */
  availability: Partial<Record<Role, Availability>>;
  taken: Set<string>;
  load: Map<string, number>;
  now: Date;
  /** When each interviewer takes sessions (1:1 Aligned tab → Working hours). */
  hours: WorkingHours;
  /** History import (Settings → 1:1): also look up earlier bookings that aren't in the tracker yet. */
  importPast?: boolean;
  /** Each interviewer's Zoom (in-house 1:1s), by interviewer id. */
  zoom: Map<number, ZoomConnectionRow>;
}

export interface SyncSummary {
  ok: boolean;
  more: boolean;
  error?: string;
  sheet?: { rows: number; deleted: number; noPosition: number };
  tests?: Partial<Record<Role, { moved: number; added: number; review?: number; linked?: number; error?: string }>>;
  plan?: { toBook: number; noEmail: number; alreadyBooked: number; furtherAlong: number; belowMark: number; notInTracker: number };
  noEmail?: { name: string; phone: string; role: Role; percentage: number | null }[];
  booked: { name: string; role: Role; at: string; interviewer: string | null; linked?: boolean }[];
  bookingErrors: { name: string; error: string }[];
  bookingOff?: string;
  /** People waiting because the role's Day.Schedule event has no free slot in the next 10 days. */
  noSlot?: Partial<Record<Role, number>>;
  whatsapp: { sent: number; failed: number; waiting: number; held?: string };
  reminders?: { sent: number; failed: number; skipped: number; held?: string };
  /** Sessions on Day.Schedule (also booked by hand) brought into the tracker: from 2 days ago to 3 weeks ahead. */
  dsImport?: Omit<ImportSummary, "notInTracker"> & { notInTracker: number; notInTrackerNames: string[] };
}

export async function loadContext(db: SupabaseClient, now = new Date()): Promise<SyncContext> {
  const [settings, ivs, stage, hours, zoom] = await Promise.all([
    db.from("app_settings").select("value").eq("key", "oneone").maybeSingle(),
    db.from("interviewers").select("id, name, dayschedule_user_id, is_active, auto_book").order("id"),
    db.from("app_settings").select("value").eq("key", "oneone_aligned_stage_id").maybeSingle(),
    db.from("app_settings").select("value").eq("key", HOURS_KEY).maybeSingle(),
    loadZoomConnections(db),
  ]);
  if (ivs.error) throw new Error(`Couldn't read interviewers: ${ivs.error.message}. Has 0020_one_one.sql been run?`);
  let aligned = Number(stage.data?.value) || null;
  if (!aligned) {
    const s = await db.from("stages").select("id").eq("name", "1:1 Aligned").order("position").limit(1).maybeSingle();
    aligned = (s.data?.id as number | undefined) ?? null;
  }
  return {
    db,
    settings: readOneOne(settings.data?.value),
    interviewers: (ivs.data ?? []) as Interviewer[],
    alignedStageId: aligned,
    availability: {},
    taken: new Set(),
    load: new Map(),
    now,
    hours: readHours(hours.data?.value, (ivs.data ?? []) as Interviewer[]),
    zoom,
  };
}

/** Hosts that may get new bookings: active, linked to Day.Schedule, and switched on by an admin. */
const hostIds = (ctx: SyncContext) => new Set(ctx.interviewers.filter((i) => i.is_active && i.auto_book && i.dayschedule_user_id).map((i) => Number(i.dayschedule_user_id)));
const interviewerFor = (ctx: SyncContext, dsUser: number | null) => ctx.interviewers.find((i) => dsUser !== null && Number(i.dayschedule_user_id) === dsUser) ?? null;

async function availabilityFor(ctx: SyncContext, role: Role): Promise<Availability> {
  if (!ctx.availability[role]) {
    const start = istDate(ctx.now);
    const end = istDate(new Date(ctx.now.getTime() + 10 * 86_400_000));
    ctx.availability[role] = await getAvailability(ctx.settings.resources[role], start, end);
    // Existing sessions count towards each host's day, so the round robin stays even.
    if (!ctx.load.size) {
      const { data } = await ctx.db.from("one_one_sessions").select("start_at, dayschedule_user_id").gte("start_at", ctx.now.toISOString()).eq("canceled", false);
      for (const s of data ?? []) {
        const k = `${istDate(new Date(s.start_at as string))}|${s.dayschedule_user_id}`;
        ctx.load.set(k, (ctx.load.get(k) ?? 0) + 1);
      }
    }
  }
  return ctx.availability[role]!;
}

export interface BookTarget {
  candidateId: string;
  role: Role;
  name: string;
  email: string;
  phone: string;
  percentage: number | null;
  submittedAt: string | null;
  rebookOf?: string | null;
}

/**
 * Books one candidate: links a session someone already booked on Day.Schedule for this email, or takes
 * the next free slot. Saves the session and moves the candidate to 1:1 Aligned with the interviewer.
 */
export type BookResult = { ok: true; at: Date; interviewer: string | null; linked: boolean } | { ok: false; error: string; noSlot?: boolean };

/** Interviewers who can get new in-house (Zoom) 1:1s: active, switched on, and with Zoom attached. */
export const zoomHosts = (ctx: SyncContext) => ctx.interviewers.filter((i) => i.is_active && i.auto_book && ctx.zoom.has(i.id)).map((i) => i.id);

/** In-house: next free time (working hours minus sessions) and a Zoom meeting in that interviewer's account. */
async function bookOneZoom(ctx: SyncContext, t: BookTarget): Promise<BookResult> {
  const hosts = zoomHosts(ctx);
  if (!hosts.length) return { ok: false, error: "No interviewer is switched on with Zoom attached (Settings → Zoom, and the 1:1 Aligned tab switches).", noSlot: true };
  // Nobody gets two: an upcoming session for this person (not for "Rebook") is used as it is.
  const { data: upcoming } = await ctx.db
    .from("one_one_sessions")
    .select("id, start_at, interviewer_id")
    .eq("candidate_id", t.candidateId)
    .eq("canceled", false)
    .is("outcome", null)
    .gt("start_at", ctx.now.toISOString())
    .limit(1);
  if (upcoming?.length) return { ok: false, error: "Already has an upcoming 1:1." };

  const minutes = 10;
  if (!ctx.availability[t.role]) {
    // Every session of these interviewers from today on (both kinds) is busy time.
    const { data } = await ctx.db
      .from("one_one_sessions")
      .select("interviewer_id, start_at, end_at")
      .eq("canceled", false)
      .gte("start_at", `${istDate(ctx.now)}T00:00:00+05:30`)
      .in("interviewer_id", hosts);
    const rows = (data ?? []) as { interviewer_id: number | null; start_at: string; end_at: string | null }[];
    if (!ctx.load.size) {
      for (const s of rows) {
        const k = `${istDate(new Date(s.start_at))}|${s.interviewer_id}`;
        ctx.load.set(k, (ctx.load.get(k) ?? 0) + 1);
      }
    }
    const avail = inHouseAvailability({ hours: ctx.hours.hosts, interviewers: hosts, busy: busyFromSessions(rows), from: ctx.now, days: 10, minutes });
    ctx.availability.HOS = avail; // same interviewers and hours for both roles
    ctx.availability.ZBM = avail;
  }
  const slot = pickSlot(ctx.availability[t.role]!, {
    notBefore: new Date(ctx.now.getTime() + ctx.settings.leadMinutes * 60_000),
    taken: ctx.taken,
    load: ctx.load,
    hosts: new Set(hosts),
    minutes,
  });
  if (!slot) return { ok: false, error: "No free time inside the working hours in the next 10 days.", noSlot: true };
  const iv = ctx.interviewers.find((i) => i.id === slot.userId)!;
  const conn = ctx.zoom.get(iv.id)!;
  let meeting: ZoomMeeting;
  try {
    meeting = await createMeeting(toCreds(conn), { topic: `HTLB ${t.role} 1:1 · ${t.name}`, start: slot.start, minutes });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await ctx.db.from("zoom_connections").update({ last_error: msg }).eq("interviewer_id", iv.id);
    return { ok: false, error: `${iv.name}'s Zoom: ${msg}` };
  }
  const insertError = await insertSessions(ctx.db, [{
    candidate_id: t.candidateId,
    role: t.role,
    candidate_name: t.name,
    email: t.email || null,
    phone: t.phone,
    interviewer_id: iv.id,
    provider: "zoom",
    zoom_meeting_id: String(meeting.id),
    start_at: slot.start.toISOString(),
    end_at: new Date(slot.start.getTime() + minutes * 60_000).toISOString(),
    join_url: meeting.join_url,
    source: t.rebookOf ? "rebook" : "auto",
    rebook_of: t.rebookOf ?? null,
    test_percentage: t.percentage,
    test_submitted_at: t.submittedAt,
    whatsapp_status: "waiting",
    whatsapp_kind: t.rebookOf ? "rebooked" : "aligned",
  }]);
  if (insertError) {
    await deleteMeeting(toCreds(conn), String(meeting.id)).catch(() => undefined);
    return { ok: false, error: `Couldn't save the session: ${insertError}. Has 0025_zoom.sql been run?` };
  }
  await ctx.db.from("zoom_connections").update({ last_ok_at: new Date().toISOString(), last_error: null }).eq("interviewer_id", iv.id);
  if (ctx.alignedStageId) await ctx.db.rpc("move_candidates", { p_ids: [t.candidateId], p_stage_id: ctx.alignedStageId, p_interviewer_id: iv.id });
  const patch: Record<string, unknown> = { interview_at: slot.start.toISOString() };
  const { data: cand } = await ctx.db.from("candidates").select("email").eq("id", t.candidateId).maybeSingle();
  if (cand && !cand.email && t.email) Object.assign(patch, { email: t.email, email_norm: t.email.toLowerCase() });
  await ctx.db.from("candidates").update(patch).eq("id", t.candidateId);
  return { ok: true, at: slot.start, interviewer: iv.name, linked: false };
}

export async function bookOne(ctx: SyncContext, t: BookTarget): Promise<BookResult> {
  if (ctx.settings.provider === "zoom") return bookOneZoom(ctx, t);
  const resources = [ctx.settings.resources.HOS, ctx.settings.resources.ZBM];
  let booking: { id: number; start: Date; end: Date | null; userId: number | null; joinUrl: string | null } | null = null;
  let linked = false;

  // 1. Already booked by hand (same email, upcoming, not canceled)? Use that one. Not for "Rebook".
  if (!t.rebookOf) {
    try {
      const sinceDay = istDate(new Date(Date.parse(ctx.settings.since)));
      const existing = (await findBookingsByEmail(t.email, sinceDay)).filter(
        (b) => isOneOneBooking(b, resources) && !/cancel/i.test(b.status ?? "") && Date.parse(b.start_at) > ctx.now.getTime(),
      );
      const b = existing.sort((x, y) => Date.parse(x.start_at) - Date.parse(y.start_at))[0];
      if (b) {
        booking = { id: Number(b.booking_id), start: new Date(b.start_at), end: b.end_at ? new Date(b.end_at) : null, userId: hostOf(b), joinUrl: b.location?.join_url ?? null };
        linked = true;
      }
    } catch {
      /* the check is a safety net; booking goes ahead */
    }
  }

  // 2. Otherwise the next free slot (two tries, in case someone took it a moment ago).
  if (!booking) {
    const avail = await availabilityFor(ctx, t.role);
    const notBefore = new Date(ctx.now.getTime() + ctx.settings.leadMinutes * 60_000);
    const hosts = hostIds(ctx);
    if (!hosts.size) return { ok: false, error: "No interviewer is switched on for automatic 1:1s (admins: 1:1 Aligned tab or Settings → 1:1).", noSlot: true };
    let lastError = "";
    for (let attempt = 0; attempt < 2 && !booking; attempt++) {
      const minutes = Number(avail.duration) || 10;
      const slot = pickSlot(avail, {
        notBefore,
        taken: ctx.taken,
        load: ctx.load,
        hosts,
        minutes,
        // Only inside that interviewer's working hours, never in a break.
        allowed: (user, start) => {
          const iv = interviewerFor(ctx, user);
          return !!iv && fitsHours(ctx.hours.hosts[String(iv.id)], start, minutes);
        },
      });
      if (!slot) {
        if (!lastError) return { ok: false, error: "No free slot in the working hours in the next 10 days.", noSlot: true };
        break;
      }
      try {
        const b = await createBooking({ resourceId: ctx.settings.resources[t.role], hostUserId: slot.userId, start: slot.time, minutes: Number(avail.duration) || 10, name: t.name, email: t.email, phone: t.phone });
        booking = {
          id: Number(b.booking_id),
          start: new Date(b.start_at ?? slot.start),
          end: b.end_at ? new Date(b.end_at) : null,
          userId: hostOf(b) ?? slot.userId,
          joinUrl: b.location?.join_url ?? null,
        };
      } catch (e) {
        lastError = e instanceof Error ? e.message : String(e);
      }
    }
    if (!booking) return { ok: false, error: lastError };
  }

  // 3. Save it in the tracker.
  const iv = interviewerFor(ctx, booking.userId);
  const insertError = await insertSessions(ctx.db, [{
    candidate_id: t.candidateId,
    role: t.role,
    candidate_name: t.name,
    email: t.email,
    phone: t.phone,
    interviewer_id: iv?.id ?? null,
    dayschedule_booking_id: booking.id || null,
    dayschedule_user_id: booking.userId,
    start_at: booking.start.toISOString(),
    end_at: booking.end?.toISOString() ?? null,
    join_url: booking.joinUrl,
    source: linked ? "linked" : t.rebookOf ? "rebook" : "auto",
    rebook_of: t.rebookOf ?? null,
    test_percentage: t.percentage,
    test_submitted_at: t.submittedAt,
    whatsapp_status: linked ? "skipped" : "waiting",
    whatsapp_kind: t.rebookOf ? "rebooked" : "aligned",
  }]);
  const error = insertError ? { message: insertError } : null;
  if (error) {
    if (/duplicate key/i.test(error.message)) return { ok: false, error: `Day.Schedule booking #${booking.id} is already linked to another tracker record (same email?). Check it by hand.` };
    return { ok: false, error: `Booked on Day.Schedule (#${booking.id}) but couldn't save it: ${error.message}. Check Day.Schedule before booking again.` };
  }

  if (ctx.alignedStageId && iv) {
    await ctx.db.rpc("move_candidates", { p_ids: [t.candidateId], p_stage_id: ctx.alignedStageId, p_interviewer_id: iv.id });
  }
  const patch: Record<string, unknown> = { interview_at: booking.start.toISOString() };
  const { data: cand } = await ctx.db.from("candidates").select("email").eq("id", t.candidateId).maybeSingle();
  if (cand && !cand.email) Object.assign(patch, { email: t.email, email_norm: t.email.toLowerCase() });
  await ctx.db.from("candidates").update(patch).eq("id", t.candidateId);

  return { ok: true, at: booking.start, interviewer: iv?.name ?? null, linked };
}

/** Sends the waiting "1:1 aligned" WhatsApps (daytime only). */
export async function sendWaiting(ctx: SyncContext, deadline: number, onlyIds?: string[]): Promise<SyncSummary["whatsapp"]> {
  const out: SyncSummary["whatsapp"] = { sent: 0, failed: 0, waiting: 0 };
  const { db, settings } = ctx;
  const { count } = await db.from("one_one_sessions").select("id", { count: "exact", head: true }).eq("whatsapp_status", "waiting").eq("canceled", false);
  out.waiting = count ?? 0;
  if (!out.waiting) return out;
  if (!settings.whatsappOn) return { ...out, held: "WhatsApp is switched off in Settings → 1:1." };
  if (!aiSensyKeySet()) return { ...out, held: "AISENSY_API_KEY is missing in Vercel." };
  if (!canSendNow(ctx.now, settings)) return { ...out, held: `Outside sending hours: messages wait until ${settings.sendFromHour}:00 IST.` };

  let q = db
    .from("one_one_sessions")
    .select("*")
    .eq("whatsapp_status", "waiting")
    .eq("canceled", false)
    .order("start_at")
    .limit(40);
  if (onlyIds?.length) q = q.in("id", onlyIds);
  const { data } = await q;
  const batch = crypto.randomUUID();
  for (const s of data ?? []) {
    if (Date.now() > deadline) break;
    const start = new Date(s.start_at as string);
    if (start.getTime() < ctx.now.getTime()) {
      await db.from("one_one_sessions").update({ whatsapp_status: "skipped", whatsapp_error: "The session had already started.", updated_at: new Date().toISOString() }).eq("id", s.id);
      out.waiting--;
      continue;
    }
    const camp = settings.campaigns[s.role as Role];
    // aligned (first booking) · rescheduled (moved) · rebooked (after a no-show)
    const kind: WhatsAppKind = (s.whatsapp_kind as WhatsAppKind | null) ?? (s.source === "rebook" ? "rebooked" : "aligned");
    const campaignName = camp ? campaignFor(camp, kind) : "";
    if (!campaignName) continue; // no template for this role yet: keep waiting
    let link = (s.join_url as string | null) ?? null;
    if (!link && s.dayschedule_booking_id) {
      try {
        link = (await getBooking(Number(s.dayschedule_booking_id))).location?.join_url ?? null;
        if (link) await db.from("one_one_sessions").update({ join_url: link }).eq("id", s.id);
      } catch {
        /* try again next run */
      }
    }
    const needsLink = camp.params.some((p) => p.includes("{link}"));
    if (needsLink && !link) continue; // Zoom link not made yet (takes a few seconds): next run
    const phone = String(s.phone ?? "").replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone)) {
      await db.from("one_one_sessions").update({ whatsapp_status: "failed", whatsapp_error: "No valid mobile." }).eq("id", s.id);
      out.failed++;
      out.waiting--;
      continue;
    }
    const iv = ctx.interviewers.find((i) => i.id === s.interviewer_id)?.name ?? null;
    const params = sessionParams(camp.params, { name: s.candidate_name as string, start, link, interviewer: iv, role: s.role as string });
    const r = await sendAiSensy({
      campaignName,
      destination: `91${phone}`,
      userName: s.candidate_name as string,
      templateParams: params,
      media: campaignMedia(camp),
      source: "HTLB Tracker 1:1",
    });
    const nowIso = new Date().toISOString();
    await db
      .from("one_one_sessions")
      .update(r.ok ? { whatsapp_status: "sent", whatsapp_sent_at: nowIso, whatsapp_error: null, updated_at: nowIso } : { whatsapp_status: "failed", whatsapp_error: r.error, updated_at: nowIso })
      .eq("id", s.id);
    await db.from("whatsapp_messages").insert({
      candidate_id: s.candidate_id,
      candidate_name: s.candidate_name,
      role: s.role,
      destination: `91${phone}`,
      campaign: campaignName,
      campaign_label: KIND_LABEL[kind],
      template_params: params,
      batch_id: batch,
      status: r.ok ? "sent" : "failed",
      error: r.ok ? null : r.error,
      failed_at: r.ok ? null : nowIso,
    });
    if (r.ok) out.sent++;
    else out.failed++;
    out.waiting--;
  }
  return out;
}

/**
 * One sync run. `values` = the sheet as a grid (first row = headers); without it only booking of
 * already-picked people and WhatsApps happen. Stops after ~45 s and answers more: true.
 */
export async function runSync(db: SupabaseClient, values: unknown[][] | null, trigger: "schedule" | "button", now = new Date()): Promise<SyncSummary> {
  const started = Date.now();
  const deadline = started + 45_000;
  const summary: SyncSummary = { ok: true, more: false, booked: [], bookingErrors: [], whatsapp: { sent: 0, failed: 0, waiting: 0 } };
  const { data: run } = await db.from("one_one_runs").insert({ trigger }).select("id").single();

  try {
    const ctx = await loadContext(db, now);
    const picks: (BookingPick & { role: Role })[] = [];

    // 0. Day.Schedule → tracker: sessions booked by hand show up too, and nobody gets booked twice.
    if (dayScheduleKeySet()) {
      try {
        const r = { out: await reconcileUpcoming(ctx, { deadline: started + 20_000 }) };
        const { notInTracker, ...rest } = r.out;
        summary.dsImport = { ...rest, notInTracker: notInTracker.length, notInTrackerNames: notInTracker.slice(0, 20).map((x) => x.name) };
      } catch (e) {
        summary.dsImport = { seen: 0, added: 0, updated: 0, unchanged: 0, movedToAligned: 0, notInTracker: 0, notInTrackerNames: [], errors: [e instanceof Error ? e.message : String(e)] };
      }
    }

    const snapshots: { role: Role; file: ReturnType<typeof parseTestFile> }[] = [];
    const whys: Partial<Record<Role, Map<string, { w: AlignWhy; m?: string }>>> = {};
    if (values) {
      const split = sheetToRoles(values);
      summary.sheet = { rows: Math.max(values.length - 1, 0), deleted: split.deleted, noPosition: split.noPosition };
      summary.tests = {};
      summary.plan = { toBook: 0, noEmail: 0, alreadyBooked: 0, furtherAlong: 0, belowMark: 0, notInTracker: 0 };
      summary.noEmail = [];
      const ts = await loadTestSettings(db);
      const target = ts.stages.find((s) => s.id === ts.targetStageId);
      if (!target) throw new Error("The test-cleared stage is missing (Settings → Stages).");
      const progress = {
        in_progress: ts.inProgress ? { id: ts.inProgress.id, name: ts.inProgress.name, position: ts.inProgress.position } : null,
        not_started: ts.notStarted ? { id: ts.notStarted.id, name: ts.notStarted.name, position: ts.notStarted.position } : null,
      };
      const sessions = await db.from("one_one_sessions").select("candidate_id, canceled, email, phone");
      const decisions = await loadDecisions(db);

      for (const role of ROLES) {
        const file = parseTestFile(split.byRole[role]);
        if (!file.rows.length) continue;
        snapshots.push({ role, file });
        const r: { moved: number; added: number; review?: number; linked?: number; error?: string } = { moved: 0, added: 0 };
        try {
          // Who is who: mobile, then email, then a careful look at names (identify.ts).
          let ident = await identify(db, file.rows, role, split.emails, decisions);
          const opts = { shortlistedStageId: ts.shortlistedStageId, targetStage: target, progressStages: progress, passMark: null };
          const plan = planTestResults(file, ident.found, opts);
          const people = { toAdd: ident.toAdd, sameName: [], noName: [] };
          if (plan.toMove.length || people.toAdd.length) {
            const res = await applyTestResults(db, {
              fileName: `Google Sheet sync (${role})`,
              fileSize: 0,
              file,
              plan,
              targetStage: target,
              progressStages: progress,
              passMark: null,
              testRole: role,
              add: { role, people },
            });
            r.moved = res.moved;
            r.added = res.added;
          }
          r.linked = await linkContacts(db, ident.link);
          r.review = await saveReviews(db, ident.reviews, ident.settled);
          // Fresh look after the moves/adds, then who gets a 1:1.
          ident = await identify(db, file.rows, role, split.emails, decisions);
          const fresh: FoundCandidate[] = ident.found;
          const bp = planBookings({
            rows: file.rows,
            found: fresh,
            role,
            emails: split.emails,
            sessions: (sessions.data ?? []) as ExistingSession[],
            settings: ctx.settings,
            clearedPosition: target.position,
            needEmail: ctx.settings.provider === "dayschedule",
          });
          for (const [phone, w] of bp.why) {
            if (w.w === "not_in_tracker" && ident.waiting.has(phone)) bp.why.set(phone, { w: "review", m: "Waiting on the Review tab" });
          }
          whys[role] = bp.why;
          picks.push(...bp.book.map((b) => ({ ...b, role })));
          summary.plan.toBook += bp.book.length;
          summary.plan.noEmail += bp.noEmail.length;
          summary.plan.alreadyBooked += bp.alreadyBooked;
          summary.plan.furtherAlong += bp.furtherAlong;
          summary.plan.belowMark += bp.belowMark;
          summary.plan.notInTracker += bp.notInTracker;
          summary.noEmail.push(...bp.noEmail.map((x) => ({ ...x, role })));
        } catch (e) {
          r.error = e instanceof Error ? e.message : String(e);
          summary.ok = false;
        }
        summary.tests[role] = r;
      }
    }

    // Booking.
    picks.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());
    const setWhy = (p: { role: Role; row: TestRow }, w: AlignWhy, m?: string) => whys[p.role]?.set(p.row.phone, m ? { w, m } : { w });
    if (!ctx.settings.bookingOn) summary.bookingOff = picks.length ? "Booking is switched off in Settings → 1:1." : undefined;
    else if (ctx.settings.provider === "dayschedule" && !dayScheduleKeySet()) summary.bookingOff = "DAYSCHEDULE_API_KEY is missing in Vercel.";
    else if (ctx.settings.provider === "dayschedule" && picks.length && !hostIds(ctx).size) summary.bookingOff = "No interviewer is switched on for automatic 1:1s (admins: 1:1 Aligned tab or Settings → 1:1).";
    else if (ctx.settings.provider === "zoom" && picks.length && !zoomHosts(ctx).length) summary.bookingOff = "No interviewer is switched on with Zoom attached (Settings → Zoom, then the switches on the 1:1 Aligned tab).";
    else {
      let n = 0;
      const full = new Set<Role>();
      const done = new Set<string>(); // one session per person, even if they took both tests
      for (const p of picks) {
        if ((p.email && done.has(p.email)) || done.has(p.row.phone)) continue;
        if (full.has(p.role)) {
          setWhy(p, "no_slot");
          summary.noSlot = { ...summary.noSlot, [p.role]: (summary.noSlot?.[p.role] ?? 0) + 1 };
          continue;
        }
        // Day.Schedule refusing every booking means something is wrong for all: stop, don't hammer it.
        if (summary.bookingErrors.length >= 3 && !summary.booked.length) {
          summary.bookingOff = `Stopped booking: ${ctx.settings.provider === "zoom" ? "Zoom" : "Day.Schedule"} refused 3 in a row (see the errors).`;
          break;
        }
        if (n >= ctx.settings.maxPerRun || Date.now() > deadline) {
          summary.more = true;
          break;
        }
        n++;
        const name = (p.row.name ?? p.candidate.name).replace(/\s+/g, " ").trim();
        try {
          const r = await bookOne(ctx, {
            candidateId: p.candidate.id,
            role: p.role,
            name,
            email: p.email,
            phone: p.row.phone,
            percentage: p.row.percentage,
            submittedAt: p.row.submittedAt,
          });
          if (r.ok) {
            summary.booked.push({ name, role: p.role, at: r.at.toISOString(), interviewer: r.interviewer, linked: r.linked || undefined });
            setWhy(p, "booked");
            if (p.email) done.add(p.email);
            done.add(p.row.phone);
          } else if (r.noSlot) {
            full.add(p.role);
            setWhy(p, "no_slot");
            summary.noSlot = { ...summary.noSlot, [p.role]: (summary.noSlot?.[p.role] ?? 0) + 1 };
          } else {
            setWhy(p, "error", r.error);
            summary.bookingErrors.push({ name, error: r.error });
          }
        } catch (e) {
          setWhy(p, "error", e instanceof Error ? e.message : String(e));
          summary.bookingErrors.push({ name, error: e instanceof Error ? e.message : String(e) });
        }
      }
    }

    if (summary.bookingOff) for (const p of picks) if (whys[p.role]?.get(p.row.phone)?.w === "to_book") setWhy(p, "booking_off", summary.bookingOff);

    // The Test tab's numbers and the "cleared, not aligned" reasons, refreshed on every run
    // (table from 0021_test_snapshot.sql; skipped if not run yet).
    for (const { role, file } of snapshots) {
      const why = whys[role];
      await db.from("test_snapshots").upsert({
        role,
        taken_at: new Date().toISOString(),
        source: "Google Sheet",
        counts: countTestRows(file.everyone),
        people: file.everyone.map((r) => {
          const w = r.phone ? why?.get(r.phone) : undefined;
          return { n: r.name, p: r.phone, s: r.testStatus, a: r.attempted, pc: r.percentage, at: r.submittedAt, ...(w ? { w: w.w, ...(w.m ? { wm: w.m } : {}) } : {}) };
        }),
      }, { onConflict: "role" });
    }

    // WhatsApp.
    summary.whatsapp = await sendWaiting(ctx, deadline + 8_000);
    if (!summary.whatsapp.held && summary.whatsapp.waiting > 0 && Date.now() > deadline) summary.more = true;
    // 1-hour reminders (also sent every 10 minutes by the Apps Script).
    if (Date.now() < deadline) {
      summary.reminders = await sendReminders(ctx, deadline + 8_000);
    }
  } catch (e) {
    summary.ok = false;
    summary.error = e instanceof Error ? e.message : String(e);
  }

  if (run?.id) {
    // Only the short lists are kept (no test file contents).
    await db.from("one_one_runs").update({ finished_at: new Date().toISOString(), summary }).eq("id", run.id);
    if (Math.random() < 0.05) {
      const { data: old } = await db.from("one_one_runs").select("id").order("started_at", { ascending: false }).range(300, 300);
      if (old?.[0]) await db.from("one_one_runs").delete().lte("id", old[0].id);
    }
  }
  return summary;
}

// ---- Who is who (identify.ts) ---------------------------------------------------------------------

async function loadDecisions(db: SupabaseClient): Promise<Map<string, Decision>> {
  const { data, error } = await db.from("review_items").select("key, status, decision").like("key", "test:%");
  if (error) return new Map(); // 0022 not run yet
  return new Map((data ?? []).map((d) => [d.key as string, { status: d.status as Decision["status"], decision: d.decision as string | null }]));
}

async function identify(db: SupabaseClient, rows: TestRow[], role: Role, emails: Map<string, string>, decisions: Map<string, Decision>) {
  const phones = [...new Set(rows.map((r) => r.phone))];
  const mails = [...new Set(rows.map((r) => emails.get(r.phone)?.toLowerCase()).filter((x): x is string => !!x))];
  let contacts: ContactCandidate[] = [];
  const names: NameCandidate[] = [];
  const res = await db.rpc("find_candidates_by_contact", { p_phones: phones, p_emails: mails });
  if (res.error) {
    // Before 0022_find_people.sql: mobile only, as before.
    contacts = (await findByPhones(db, phones)).map((c) => ({ ...c, name_norm: null, alternate_phone: null, email_norm: null, alternate_email: null, source: null }));
  } else {
    contacts = (res.data ?? []) as ContactCandidate[];
    // Names only for the people not found by mobile or email (a small list).
    const known = new Set(contacts.flatMap((c) => [c.primary_phone, (c.alternate_phone ?? "").replace(/\D/g, "").slice(-10), c.email_norm]));
    const unknown = [...new Set(rows.filter((r) => r.name && !known.has(r.phone) && !known.has(emails.get(r.phone)?.toLowerCase() ?? "-")).map((r) => r.name as string))];
    for (let i = 0; i < unknown.length; i += 500) {
      const n = await db.rpc("find_candidates_by_name_loose", { p_role: null, p_names: unknown.slice(i, i + 500) });
      if (!n.error) names.push(...((n.data ?? []) as NameCandidate[]));
    }
  }
  return identifyRows({ rows, role, emails, contacts, names, decisions });
}

/** Keeps the mobile a person used on the test as their alternate mobile (found by email). */
async function linkContacts(db: SupabaseClient, link: { candidateId: string; phone?: string; email?: string }[]): Promise<number> {
  let n = 0;
  for (const l of link) {
    const patch: Record<string, string> = {};
    if (l.phone) patch.alternate_phone = l.phone;
    if (l.email) patch.alternate_email = l.email;
    const { error } = await db.from("candidates").update(patch).eq("id", l.candidateId);
    if (!error) n++;
  }
  return n;
}

/** New questions for the Review tab (open ones are refreshed, settled ones are not asked again). */
async function saveReviews(db: SupabaseClient, drafts: ReviewDraft[], settled: string[]): Promise<number> {
  if (settled.length) {
    await db.from("review_items").update({ status: "done", decision: "found", resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() }).in("key", settled).eq("status", "open");
  }
  if (!drafts.length) return 0;
  const { data: existing, error } = await db.from("review_items").select("key, status").in("key", drafts.map((d) => d.key));
  if (error) return 0; // 0022 not run yet
  const status = new Map((existing ?? []).map((e) => [e.key as string, e.status as string]));
  const fresh = drafts.filter((d) => !status.has(d.key));
  const open = drafts.filter((d) => status.get(d.key) === "open");
  if (fresh.length) await db.from("review_items").insert(fresh.map((d) => ({ key: d.key, kind: d.kind, role: d.role, title: d.title, details: d.details, candidate_ids: d.candidate_ids })));
  for (const d of open) await db.from("review_items").update({ title: d.title, details: d.details, candidate_ids: d.candidate_ids, updated_at: new Date().toISOString() }).eq("key", d.key).eq("status", "open");
  return drafts.length;
}
