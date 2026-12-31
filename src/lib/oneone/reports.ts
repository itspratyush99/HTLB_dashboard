/**
 * Targets and WhatsApp reports (release "Bakul").
 *   • Each interviewer has a monthly target of 1:1s TAKEN (Selected + Rejected = the candidate joined).
 *   • "Pulse": today's and this month's numbers per interviewer, live, from the same counting as the
 *     Sessions tab (loadStats).
 *   • Reports: every day at 9 PM (today) and every Sunday at 9 PM (Mon–Sun) a WhatsApp goes to the
 *     admin numbers in Settings: one message per interviewer with sessions, plus the total.
 *     Sent by the 10-minute reminder run (Apps Script remindNow), so nothing else needs scheduling.
 * Settings in app_settings "oneone_reports"; what was last sent in "oneone_reports_sent".
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dayRange, loadStats } from "@/lib/analytics/session-stats";
import type { CalcRow } from "@/lib/analytics/sessions-calc";
import { sendAiSensy } from "@/lib/whatsapp/aisensy";

export interface ReportSettings {
  target: number; // monthly 1:1s taken, per interviewer
  numbers: string[]; // admin WhatsApp numbers, 10 digits
  daily: boolean;
  weekly: boolean;
  campaign: string; // AI Sensy API campaign of the report template
}
export const REPORT_DEFAULTS: ReportSettings = { target: 500, numbers: [], daily: true, weekly: true, campaign: "htlb_session_report" };

export async function readReportSettings(db: SupabaseClient): Promise<ReportSettings> {
  const { data } = await db.from("app_settings").select("value").eq("key", "oneone_reports").maybeSingle();
  const v = (data?.value ?? {}) as Partial<ReportSettings>;
  return {
    target: Number.isFinite(Number(v.target)) && Number(v.target) > 0 ? Math.round(Number(v.target)) : REPORT_DEFAULTS.target,
    numbers: Array.isArray(v.numbers) ? v.numbers.map((n) => String(n).replace(/\D/g, "").slice(-10)).filter((n) => /^[6-9]\d{9}$/.test(n)) : [],
    daily: v.daily !== false,
    weekly: v.weekly !== false,
    campaign: typeof v.campaign === "string" && v.campaign.trim() ? v.campaign.trim() : REPORT_DEFAULTS.campaign,
  };
}

// ---- dates (India time) ----------------------------------------------------------------------
const IST = "Asia/Kolkata";
export const istDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const istHour = (d: Date) => Number(new Intl.DateTimeFormat("en-GB", { timeZone: IST, hour: "2-digit", hourCycle: "h23" }).format(d));
const istWeekday = (d: Date) => new Date(`${istDay(d)}T12:00:00+05:30`).getUTCDay(); // 0 = Sunday
const addDays = (day: string, n: number) => istDay(new Date(Date.parse(`${day}T12:00:00+05:30`) + n * 86_400_000));
const label = (day: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(new Date(`${day}T12:00:00+05:30`));
export function monthBounds(now: Date): { first: string; last: string; daysLeft: number } {
  const today = istDay(now);
  const [y, m] = today.split("-").map(Number);
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  const last = istDay(new Date(Date.parse(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01T12:00:00+05:30`) - 86_400_000));
  const daysLeft = Math.round((Date.parse(`${last}T12:00:00+05:30`) - Date.parse(`${today}T12:00:00+05:30`)) / 86_400_000) + 1;
  return { first, last, daysLeft };
}

// ---- pulse -------------------------------------------------------------------------------------
export interface PulseRow {
  id: number;
  name: string;
  color: string;
  today: CalcRow["counts"];
  month: CalcRow["counts"];
}
const zeroCounts = (): CalcRow["counts"] => ({ aligned: 0, taken: 0, selected: 0, rejected: 0, noShow: 0, notMarked: 0, upcoming: 0, movedAway: 0, loi: 0, loiSent: 0 });

export async function computePulse(db: SupabaseClient, now: Date, only: number | null): Promise<{ rows: PulseRow[]; target: number; daysLeft: number; today: string }> {
  const today = istDay(now);
  const { first, last, daysLeft } = monthBounds(now);
  const [settings, t, m] = await Promise.all([
    readReportSettings(db),
    loadStats(db, { ...dayRange(today, today), only, people: false }),
    loadStats(db, { ...dayRange(first, last), only, people: false }),
  ]);
  const byId = (rows: CalcRow[], id: number) => rows.find((r) => r.id === id)?.counts ?? zeroCounts();
  const rows = m.interviewers
    .filter((i) => (only === null ? i.is_active || m.rows.some((r) => r.id === i.id) : i.id === only))
    .map((i) => ({ id: i.id, name: i.name, color: i.color, today: byId(t.rows, i.id), month: byId(m.rows, i.id) }))
    .sort((a, b) => b.month.taken - a.month.taken || b.month.aligned - a.month.aligned);
  return { rows, target: settings.target, daysLeft, today };
}

// ---- WhatsApp reports --------------------------------------------------------------------------
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");

/** The template's 11 values, in order (see REPORT_TEMPLATE in the setup guide). */
export function reportParams(title: string, period: string, c: CalcRow["counts"], monthTaken: number, target: number): string[] {
  return [
    title,
    period,
    String(c.aligned),
    String(c.taken),
    String(c.selected),
    String(c.rejected),
    String(c.noShow),
    String(c.loiSent),
    pct(c.taken, c.taken + c.noShow),
    pct(c.loiSent, c.taken),
    `${monthTaken} of ${target} (${pct(monthTaken, target)})`,
  ];
}

export interface ReportResult {
  kind: "daily" | "weekly";
  period: string;
  sent: number;
  failed: number;
  errors: string[];
}

export async function sendReport(db: SupabaseClient, kind: "daily" | "weekly", now: Date, toOverride?: string[]): Promise<ReportResult> {
  const settings = await readReportSettings(db);
  const today = istDay(now);
  const fromDay = kind === "daily" ? today : addDays(today, -((istWeekday(now) + 6) % 7)); // Monday
  const toDay = kind === "daily" ? today : addDays(fromDay, 6);
  const period = kind === "daily" ? label(today) : `${label(fromDay)} – ${label(toDay)}`;
  const out: ReportResult = { kind, period, sent: 0, failed: 0, errors: [] };
  const numbers = toOverride ?? settings.numbers;
  if (!numbers.length) {
    out.errors.push("No admin WhatsApp numbers in Settings.");
    return out;
  }
  const { first, last } = monthBounds(now);
  const [st, month] = await Promise.all([loadStats(db, { ...dayRange(fromDay, toDay), people: false }), loadStats(db, { ...dayRange(first, last), people: false })]);
  const monthTaken = (id: number | null) => month.rows.find((r) => r.id === id)?.counts.taken ?? 0;

  const messages: string[][] = [];
  for (const r of st.rows) {
    if (r.id === null) continue; // "No interviewer" shows only in the total
    if (!r.counts.aligned && !r.counts.loiSent && !r.counts.taken) continue;
    const name = st.interviewers.find((i) => i.id === r.id)?.name ?? `#${r.id}`;
    messages.push(reportParams(`${name} · ${kind === "daily" ? "Daily" : "Weekly"} 1:1 report`, period, r.counts, monthTaken(r.id), settings.target));
  }
  const ivCount = Math.max(1, month.interviewers.filter((i) => i.is_active).length);
  messages.push(
    reportParams(`Team total · ${kind === "daily" ? "Daily" : "Weekly"} 1:1 report`, period, st.total.counts, month.total.counts.taken, settings.target * ivCount),
  );

  for (const n of numbers)
    for (const params of messages) {
      const r = await sendAiSensy({ campaignName: settings.campaign, destination: `91${n}`, userName: "HTLB Admin", templateParams: params, source: `HTLB Tracker ${kind} report` });
      if (r.ok) out.sent++;
      else {
        out.failed++;
        if (!out.errors.includes(r.error)) out.errors.push(r.error);
      }
    }
  return out;
}

/** Called by the 10-minute run: sends the daily report after 9 PM, and the weekly one on Sunday after 9 PM, once each. */
export async function maybeSendReports(db: SupabaseClient, now = new Date()): Promise<ReportResult[]> {
  if (istHour(now) < 21) return [];
  const settings = await readReportSettings(db);
  if (!settings.numbers.length) return [];
  const { data } = await db.from("app_settings").select("value").eq("key", "oneone_reports_sent").maybeSingle();
  const sent = (data?.value ?? {}) as { daily?: string; weekly?: string; last?: ReportResult[] };
  const today = istDay(now);
  const done: ReportResult[] = [];
  if (settings.daily && sent.daily !== today) {
    sent.daily = today; // claim first, so two runs never both send
    await db.from("app_settings").upsert({ key: "oneone_reports_sent", value: sent });
    done.push(await sendReport(db, "daily", now));
  }
  if (settings.weekly && istWeekday(now) === 0 && sent.weekly !== today) {
    sent.weekly = today;
    await db.from("app_settings").upsert({ key: "oneone_reports_sent", value: sent });
    done.push(await sendReport(db, "weekly", now));
  }
  if (done.length) await db.from("app_settings").upsert({ key: "oneone_reports_sent", value: { ...sent, last: done, lastAt: now.toISOString() } });
  return done;
}
