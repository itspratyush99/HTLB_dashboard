/**
 * The 1-hour WhatsApp reminder (release "Ushiki"). Runs every 10 minutes (Apps Script →
 * /api/oneone/reminders) and at the end of every sync. Each session gets one reminder for its time,
 * about `reminderMinutes` before it starts, with the time and the Zoom link; a session moved to
 * another time gets a new one for the new time.
 *
 * No reminder when: the session is cancelled or already marked; it starts in under 5 minutes; the
 * booking / rescheduled message went out less than 30 minutes ago (they've just been told); that
 * message is still waiting to go; it's outside the sending hours; or no reminder campaign is set.
 */
import "server-only";
import type { Role } from "@/lib/naukri/types";
import { aiSensyKeySet, sendAiSensy } from "@/lib/whatsapp/aisensy";
import { campaignMedia } from "@/lib/whatsapp/campaigns";
import { getBooking } from "./dayschedule";
import { canSendNow, sessionParams } from "./plan";
import type { SyncContext } from "./sync";

export interface ReminderRow {
  start_at: string;
  canceled: boolean;
  outcome: string | null;
  reminder_for: string | null;
  whatsapp_status: string | null;
  whatsapp_sent_at: string | null;
}

export type ReminderDecision = "send" | "not_yet" | "skip_recent" | "wait_booking_message" | "too_late" | "done";

/** Pure: what to do with one session now. */
export function reminderDecision(s: ReminderRow, now: number, minutes: number): ReminderDecision {
  const start = Date.parse(s.start_at);
  if (s.canceled || s.outcome) return "done";
  if (s.reminder_for && Date.parse(s.reminder_for) === start) return "done"; // already reminded for this time
  if (start - now > minutes * 60_000) return "not_yet";
  if (start - now < 5 * 60_000) return "too_late";
  if (s.whatsapp_status === "waiting") return "wait_booking_message";
  if (s.whatsapp_status === "sent" && s.whatsapp_sent_at && now - Date.parse(s.whatsapp_sent_at) < 30 * 60_000) return "skip_recent";
  return "send";
}

export interface ReminderSummary {
  sent: number;
  failed: number;
  skipped: number;
  held?: string;
}

export async function sendReminders(ctx: SyncContext, deadline: number): Promise<ReminderSummary> {
  const out: ReminderSummary = { sent: 0, failed: 0, skipped: 0 };
  const { db, settings } = ctx;
  const camps = settings.campaigns;
  if (!camps.HOS.reminderCampaign && !camps.ZBM.reminderCampaign) return { ...out, held: "No reminder campaign in Settings → 1:1." };
  if (!settings.whatsappOn) return { ...out, held: "WhatsApp is switched off in Settings → 1:1." };
  if (!aiSensyKeySet()) return { ...out, held: "AISENSY_API_KEY is missing in Vercel." };
  const now = Date.now();
  if (!canSendNow(new Date(now), settings)) return { ...out, held: `Outside sending hours (${settings.sendFromHour}:00–${settings.sendToHour}:00 IST).` };

  const { data, error } = await db
    .from("one_one_sessions")
    .select("*")
    .eq("canceled", false)
    .is("outcome", null)
    .gte("start_at", new Date(now + 5 * 60_000).toISOString())
    .lte("start_at", new Date(now + settings.reminderMinutes * 60_000).toISOString())
    .order("start_at")
    .limit(60);
  if (error) return { ...out, held: /reminder_for/.test(error.message) ? "Run 0024_reminders.sql in Supabase." : error.message };

  const batch = crypto.randomUUID();
  for (const s of data ?? []) {
    if (Date.now() > deadline) break;
    const decision = reminderDecision(s as ReminderRow, Date.now(), settings.reminderMinutes);
    if (decision === "done" || decision === "not_yet" || decision === "wait_booking_message") continue;
    const camp = camps[s.role as Role];
    if (!camp?.reminderCampaign) continue;
    const nowIso = new Date().toISOString();
    if (decision !== "send") {
      await db
        .from("one_one_sessions")
        .update({ reminder_for: s.start_at, reminder_status: "skipped", reminder_error: decision === "skip_recent" ? "The booking message went out less than 30 minutes before." : "Too close to the start.", updated_at: nowIso })
        .eq("id", s.id);
      out.skipped++;
      continue;
    }
    let link = (s.join_url as string | null) ?? null;
    if (!link && s.dayschedule_booking_id) {
      try {
        link = (await getBooking(Number(s.dayschedule_booking_id))).location?.join_url ?? null;
        if (link) await db.from("one_one_sessions").update({ join_url: link }).eq("id", s.id);
      } catch {
        /* next run */
      }
    }
    if (!link && camp.reminderParams.some((p) => p.includes("{link}"))) continue; // no Zoom link yet: next run
    const phone = String(s.phone ?? "").replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(phone)) {
      await db.from("one_one_sessions").update({ reminder_for: s.start_at, reminder_status: "failed", reminder_error: "No valid mobile.", updated_at: nowIso }).eq("id", s.id);
      out.failed++;
      continue;
    }
    const iv = ctx.interviewers.find((i) => i.id === s.interviewer_id)?.name ?? null;
    const params = sessionParams(camp.reminderParams, { name: s.candidate_name as string, start: new Date(s.start_at as string), link, interviewer: iv, role: s.role as string });
    const r = await sendAiSensy({
      campaignName: camp.reminderCampaign,
      destination: `91${phone}`,
      userName: s.candidate_name as string,
      templateParams: params,
      media: campaignMedia(camp),
      source: "HTLB Tracker 1:1 reminder",
    });
    await db
      .from("one_one_sessions")
      .update(
        r.ok
          ? { reminder_for: s.start_at, reminder_status: "sent", reminder_sent_at: nowIso, reminder_error: null, updated_at: nowIso }
          : { reminder_for: s.start_at, reminder_status: "failed", reminder_error: r.error, updated_at: nowIso },
      )
      .eq("id", s.id);
    await db.from("whatsapp_messages").insert({
      candidate_id: s.candidate_id,
      candidate_name: s.candidate_name,
      role: s.role,
      destination: `91${phone}`,
      campaign: camp.reminderCampaign,
      campaign_label: "1:1 reminder",
      template_params: params,
      batch_id: batch,
      status: r.ok ? "sent" : "failed",
      error: r.ok ? null : r.error,
      failed_at: r.ok ? null : nowIso,
    });
    if (r.ok) out.sent++;
    else out.failed++;
  }
  return out;
}
