/**
 * AI Sensy Project Webhook → https://<site>/api/aisensy/webhook
 *
 * Open to the internet (no login), so every request must carry a valid X-AiSensy-Signature made with
 * the shared secret in AISENSY_WEBHOOK_SECRET; anything else is refused before it touches the database.
 * Topics to tick in AI Sensy: contact.campaign.sent, contact.campaign.delivered, contact.campaign.read,
 * message.status.updated, message.sender.user.
 *
 * AI Sensy expects a 2xx within 5 seconds and retries a failed delivery once after 5 minutes. Never answer
 * 410: AI Sensy would switch the webhook off.
 */
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { parseEvent, verifySignature } from "@/lib/whatsapp/webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY = 256 * 1024;

export async function POST(request: NextRequest) {
  const secret = process.env.AISENSY_WEBHOOK_SECRET?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!secret || !serviceKey) return NextResponse.json({ ok: false, error: "Webhook not configured" }, { status: 503 });

  const raw = await request.text();
  if (raw.length > MAX_BODY) return NextResponse.json({ ok: false, error: "Too large" }, { status: 413 });
  if (!verifySignature(raw, request.headers.get("x-aisensy-signature"), secret)) {
    return NextResponse.json({ ok: false, error: "Bad signature" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "Not JSON" }, { status: 400 });
  }
  const e = parseEvent(body);

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await db.rpc("whatsapp_webhook", {
    p_notification_id: e.notificationId,
    p_topic: e.topic,
    p_kind: e.kind,
    p_status: e.status,
    p_phone: e.phone,
    p_campaign: e.campaign,
    p_text: e.text,
    p_error: e.error,
    p_at: e.at,
    p_payload: body,
  });
  if (error) {
    console.error("[aisensy webhook]", error.message);
    return NextResponse.json({ ok: false, error: "Could not save" }, { status: 500 }); // AI Sensy retries in 5 minutes
  }
  // Now and then, drop raw notifications older than 60 days.
  if (Math.random() < 0.01) await db.rpc("whatsapp_events_prune");
  return NextResponse.json({ ok: true, ...(data as object) });
}

/** Opening the address in a browser just says it is there. */
export function GET() {
  return NextResponse.json({ ok: true, service: "HTLB tracker · AI Sensy webhook" });
}
