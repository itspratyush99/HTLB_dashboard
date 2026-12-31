/**
 * 1-hour reminders → POST https://<site>/api/oneone/reminders
 *
 * Called every 10 minutes by the Apps Script (remindNow), with
 *   Authorization: Bearer <ONEONE_SYNC_SECRET>
 * Light: reads no sheet and books nobody; only sends the reminders that are due, and after 9 PM the
 * daily / Sunday-weekly 1:1 reports to the admin numbers (once each).
 */
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { sendReminders } from "@/lib/oneone/reminders";
import { loadContext, serviceClient } from "@/lib/oneone/sync";
import { maybeSendReports } from "@/lib/oneone/reports";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(header: string | null, secret: string) {
  const got = Buffer.from((header ?? "").replace(/^Bearer\s+/i, "").trim());
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(request: NextRequest) {
  const secret = process.env.ONEONE_SYNC_SECRET?.trim();
  if (!secret || secret.length < 24) return NextResponse.json({ ok: false, error: "Not configured (ONEONE_SYNC_SECRET)." }, { status: 503 });
  if (!authorised(request.headers.get("authorization"), secret)) return NextResponse.json({ ok: false, error: "Not authorised" }, { status: 401 });
  const db = serviceClient();
  if (!db) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." }, { status: 503 });
  try {
    const ctx = await loadContext(db, new Date());
    const r = await sendReminders(ctx, Date.now() + 40_000);
    // Daily (9 PM) and Sunday (9 PM) WhatsApp reports to the admin numbers, once each.
    const reports = await maybeSendReports(db).catch((e: unknown) => [{ error: e instanceof Error ? e.message : String(e) }]);
    return NextResponse.json({ ok: true, ...r, reports });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
