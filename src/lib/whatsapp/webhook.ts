/**
 * Reads AI Sensy "Project Webhook" notifications (Developer Hub → Project Webhooks).
 * Format, from AI Sensy's docs (aisensy.stoplight.io → Project API → Project Webhook):
 *
 *   POST, JSON, header X-AiSensy-Signature = hex HMAC-SHA256 of the raw body with the webhook's shared secret
 *   { id, created_at, topic, delivery_attempt, app_id, webhook_id, project_id, data }
 *
 *   contact.campaign.sent | .delivered | .read   data = { contact: CONTACT, message: MESSAGE }
 *   message.status.updated                        data = { message: MESSAGE }
 *   message.sender.user (a reply)                 data = { message: MESSAGE }
 *
 *   CONTACT: { phone_number, name, ... }
 *   MESSAGE: { phone_number, campaign: { name, sent_at }, sender, message_content: {...}, message_type,
 *              status, is_HSM, delivered_at, read_at, sent_at, failed_at, failureResponse: { code, reason }, messageId }
 *
 * AI Sensy calls webhooks "beta" and leaves some values undocumented (the status words, message_content),
 * so reading is forgiving, and every raw notification is also kept in whatsapp_events.
 * Notifications can arrive twice and out of order: the notification id is stored once, and a status
 * never goes backwards (see shouldApply).
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export type WhatsAppStatus = "sent" | "failed" | "delivered" | "read" | "replied";

export interface ParsedEvent {
  notificationId: string | null;
  topic: string;
  kind: "status" | "reply" | "ignore";
  status: WhatsAppStatus | null;
  phone: string | null; // 10-digit Indian mobile when it can be read
  campaign: string | null; // AI Sensy campaign name, when the message belongs to one
  text: string | null; // reply text
  error: string | null; // failure reason
  at: string | null; // ISO time of the event
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

function get(o: unknown, path: string): unknown {
  let cur: unknown = o;
  for (const k of path.split(".")) {
    if (!isObj(cur)) return undefined;
    cur = cur[k];
  }
  return cur;
}
const first = (o: unknown, paths: string[]) => {
  for (const p of paths) {
    const v = str(get(o, p));
    if (v) return v;
  }
  return null;
};

/** "+91 98765-43210" / "919876543210" → "9876543210". Anything else that has 8+ digits: the digits. */
export function normalisePhone(v: string | null): string | null {
  if (!v) return null;
  let d = v.replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length >= 8 ? d : null;
}

export function toStatus(v: string | null): WhatsAppStatus | null {
  if (!v) return null;
  if (/fail|undeliver|reject|error/i.test(v)) return "failed";
  if (/\bread\b|seen/i.test(v)) return "read";
  if (/deliver/i.test(v)) return "delivered";
  if (/\bsent\b|submitted|accepted|queued|enqueued/i.test(v)) return "sent";
  return null;
}

/** Order of a message's life. Notifications arrive out of order, so a later stage never goes back. */
export const STATUS_RANK: Record<WhatsAppStatus, number> = { failed: 0, sent: 1, delivered: 2, read: 3, replied: 4 };

/** True when an event with `next` should change a message that is now `current`. */
/** (The database applies the same rule in whatsapp_webhook().) */
export function shouldApply(current: WhatsAppStatus, next: WhatsAppStatus): boolean {
  if (next === "sent") return false; // every message starts as sent
  if (next === "failed") return current === "sent"; // a failure only counts before delivery
  return STATUS_RANK[next] > STATUS_RANK[current]; // delivered/read after a failure report: trust it
}

/** AI Sensy times are milliseconds (sometimes seconds or ISO text). */
function toIso(v: unknown): string | null {
  if (typeof v === "number" && v > 0) return new Date(v < 1e12 ? v * 1000 : v).toISOString();
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) return toIso(n);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  return null;
}

/** The text of a reply: plain text, a button tap or a list choice; otherwise "[image]", "[document]"… */
function replyText(msg: unknown): string | null {
  const text = first(msg, [
    "message_content.text",
    "message_content.text.body",
    "message_content.body",
    "message_content.button.text",
    "message_content.button.payload",
    "message_content.interactive.button_reply.title",
    "message_content.interactive.list_reply.title",
    "message_content.title",
    "message_content.caption",
    "message_content.payload",
    "text",
  ]);
  if (text) return text.slice(0, 2000);
  const type = first(msg, ["message_type"]);
  return type && !/^text$/i.test(type) ? `[${type.toLowerCase()}]` : null;
}

export function parseEvent(body: unknown): ParsedEvent {
  const topic = (first(body, ["topic"]) ?? "").toLowerCase();
  const data = get(body, "data");
  const msg = get(data, "message");
  const base = {
    notificationId: first(body, ["id"]),
    topic,
    phone: normalisePhone(first(msg, ["phone_number"]) ?? first(data, ["contact.phone_number"])),
    campaign: first(msg, ["campaign.name"]),
  };

  // A candidate wrote to us.
  if (topic === "message.sender.user") {
    return { ...base, kind: "reply", status: "replied", text: replyText(msg), error: null, at: toIso(get(body, "created_at")) };
  }

  // Campaign progress: sent / delivered / read (the topic says which).
  const m = /^contact\.campaign\.(sent|delivered|read|failed)$/.exec(topic);
  let status: WhatsAppStatus | null = m ? (m[1] as WhatsAppStatus) : null;
  // A status change of any message (this is where failures arrive).
  if (!status && topic === "message.status.updated") status = toStatus(first(msg, ["status"]));
  if (!status) return { ...base, kind: "ignore", status: null, text: null, error: null, at: null };

  const at =
    toIso(get(msg, status === "read" ? "read_at" : status === "delivered" ? "delivered_at" : status === "failed" ? "failed_at" : "sent_at")) ??
    toIso(get(body, "created_at"));
  const error =
    status === "failed"
      ? [first(msg, ["failureResponse.reason"]), first(msg, ["failureResponse.code"]) && `code ${first(msg, ["failureResponse.code"])}`].filter(Boolean).join(" · ") || "Failed (no reason given)"
      : null;
  return { ...base, kind: "status", status, text: null, error, at };
}

/**
 * True when `signature` (the X-AiSensy-Signature header) is the hex HMAC-SHA256 of the body with `secret`.
 * AI Sensy's own example signs JSON.stringify(body), which matches the raw body for their compact JSON;
 * both spellings are accepted.
 */
export function verifySignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature || !secret) return false;
  const given = signature.trim().replace(/^sha256=/i, "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const candidates = [rawBody];
  try {
    const compact = JSON.stringify(JSON.parse(rawBody));
    if (compact !== rawBody) candidates.push(compact);
  } catch {
    /* not JSON: only the raw body */
  }
  const g = Buffer.from(given, "hex");
  return candidates.some((text) => {
    const h = Buffer.from(createHmac("sha256", secret).update(text).digest("hex"), "hex");
    return h.length === g.length && timingSafeEqual(h, g);
  });
}
