/**
 * Automatic 1:1 sync → POST https://<site>/api/oneone/sync
 *
 * Called every 2 hours by the Apps Script on the portal's sheet (apps-script/OneOneSync.gs), with
 *   Authorization: Bearer <ONEONE_SYNC_SECRET>     body: { "values": [[header…], [row…], …] }
 * Open to the internet (no login), so anything without the secret is refused before it touches the
 * database. Answers { more: true } when there is more to do; the script then calls again.
 */
import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { runSync, serviceClient } from "@/lib/oneone/sync";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BODY = 4 * 1024 * 1024;

function authorised(header: string | null, secret: string) {
  const got = Buffer.from((header ?? "").replace(/^Bearer\s+/i, "").trim());
  const want = Buffer.from(secret);
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function POST(request: NextRequest) {
  const secret = process.env.ONEONE_SYNC_SECRET?.trim();
  if (!secret || secret.length < 24) return NextResponse.json({ ok: false, error: "Sync not configured (ONEONE_SYNC_SECRET)." }, { status: 503 });
  if (!authorised(request.headers.get("authorization"), secret)) return NextResponse.json({ ok: false, error: "Not authorised" }, { status: 401 });

  const db = serviceClient();
  if (!db) return NextResponse.json({ ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." }, { status: 503 });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ ok: false, error: "Too large" }, { status: 413 });
  let values: unknown[][] | null = null;
  if (raw.trim()) {
    try {
      const body = JSON.parse(raw) as { values?: unknown };
      if (Array.isArray(body.values)) values = body.values.filter(Array.isArray) as unknown[][];
    } catch {
      return NextResponse.json({ ok: false, error: "Not JSON" }, { status: 400 });
    }
  }

  const summary = await runSync(db, values, "schedule");
  // Names and times only: no phone numbers or emails go back to the script's logs.
  return NextResponse.json({
    ok: summary.ok,
    more: summary.more,
    error: summary.error,
    booked: summary.booked.length,
    bookingErrors: summary.bookingErrors.length,
    noEmail: summary.plan?.noEmail ?? 0,
    whatsapp: summary.whatsapp,
    bookingOff: summary.bookingOff,
    noSlot: summary.noSlot,
    dayschedule: summary.dsImport ? { added: summary.dsImport.added, updated: summary.dsImport.updated, notInTracker: summary.dsImport.notInTracker } : undefined,
  });
}
