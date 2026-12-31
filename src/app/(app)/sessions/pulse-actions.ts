"use server";

import { revalidatePath } from "next/cache";
import { sessionScope } from "@/lib/analytics/scope";
import { serviceClient } from "@/lib/oneone/sync";
import { computePulse, readReportSettings, sendReport, type PulseRow, type ReportResult, type ReportSettings } from "@/lib/oneone/reports";

type Fail = { ok: false; error: string };

/** Today and this month per interviewer (own only for an interviewer login), against the monthly target. */
export async function getPulse(): Promise<{ ok: true; rows: PulseRow[]; target: number; daysLeft: number; today: string; at: string } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  try {
    const now = new Date();
    return { ok: true, ...(await computePulse(db, now, sc.only)), at: now.toISOString() };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function getReportSettings(): Promise<{ ok: true; settings: ReportSettings; last: { lastAt?: string; last?: ReportResult[] } } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  if (!sc.isAdmin) return { ok: false, error: "Only admins can change reports." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const { data } = await db.from("app_settings").select("value").eq("key", "oneone_reports_sent").maybeSingle();
  return { ok: true, settings: await readReportSettings(db), last: (data?.value ?? {}) as { lastAt?: string; last?: ReportResult[] } };
}

export async function saveReportSettings(input: ReportSettings): Promise<{ ok: true; settings: ReportSettings } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  if (!sc.isAdmin) return { ok: false, error: "Only admins can change reports." };
  const numbers = [...new Set((input.numbers ?? []).map((n) => String(n).replace(/\D/g, "").slice(-10)))];
  const bad = numbers.filter((n) => !/^[6-9]\d{9}$/.test(n));
  if (bad.length) return { ok: false, error: `Not a valid Indian mobile: ${bad.join(", ")}` };
  if (numbers.length > 10) return { ok: false, error: "Up to 10 numbers." };
  const target = Math.round(Number(input.target));
  if (!(target > 0 && target <= 100_000)) return { ok: false, error: "Target must be a number above 0." };
  if (!/^[A-Za-z0-9_\- ]{1,100}$/.test((input.campaign ?? "").trim())) return { ok: false, error: "Campaign name: letters, digits, _ and - only." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const settings: ReportSettings = { target, numbers, daily: !!input.daily, weekly: !!input.weekly, campaign: input.campaign.trim() };
  const { error } = await db.from("app_settings").upsert({ key: "oneone_reports", value: settings });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/sessions");
  return { ok: true, settings };
}

/** "Send a test now": today's daily (or this week's) report, to one number or to all saved numbers. */
export async function sendTestReport(input: { kind: "daily" | "weekly"; to?: string | null }): Promise<{ ok: true; result: ReportResult } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  if (!sc.isAdmin) return { ok: false, error: "Only admins can send reports." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const to = input.to ? String(input.to).replace(/\D/g, "").slice(-10) : null;
  if (to && !/^[6-9]\d{9}$/.test(to)) return { ok: false, error: "Not a valid Indian mobile." };
  try {
    return { ok: true, result: await sendReport(db, input.kind === "weekly" ? "weekly" : "daily", new Date(), to ? [to] : undefined) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
