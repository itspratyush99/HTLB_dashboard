/**
 * Zoom (release "Violet"): the tracker makes each 1:1 as a Zoom meeting in the interviewer's own Zoom
 * account, through a Server-to-Server OAuth app they create on that account (Settings → Zoom has the
 * steps). Server only. The client secret is stored encrypted (AES-256-GCM); the key comes from
 * ZOOM_ENCRYPTION_KEY, or is derived from SUPABASE_SERVICE_ROLE_KEY when that isn't set.
 *
 * Zoom limits: 100 meeting creates/updates per host per day; free accounts end meetings at 40 minutes
 * and one host runs one meeting at a time (fine for back-to-back 10-minute 1:1s).
 */
import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

const API = "https://api.zoom.us/v2";

// ---------------------------------------------------------------- secret storage

function key(): Buffer {
  const own = process.env.ZOOM_ENCRYPTION_KEY?.trim();
  const base = own || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!base) throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing in Vercel.");
  return Buffer.from(hkdfSync("sha256", base, "htlb-tracker", "zoom-client-secret", 32));
}

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64"), c.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decryptSecret(stored: string): string {
  const [v, iv, tag, body] = stored.split(".");
  if (v !== "v1" || !iv || !tag || !body) throw new Error("Saved Zoom secret is unreadable: attach Zoom again.");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  d.setAuthTag(Buffer.from(tag, "base64"));
  try {
    return Buffer.concat([d.update(Buffer.from(body, "base64")), d.final()]).toString("utf8");
  } catch {
    throw new Error("Saved Zoom secret can't be unlocked (the server key changed): attach Zoom again.");
  }
}

// ---------------------------------------------------------------- API

export interface ZoomCreds {
  accountId: string;
  clientId: string;
  clientSecret: string;
  hostEmail: string;
}

const tokens = new Map<string, { token: string; until: number }>();

async function token(c: ZoomCreds): Promise<string> {
  const k = `${c.accountId}|${c.clientId}`;
  const hit = tokens.get(k);
  if (hit && hit.until > Date.now()) return hit.token;
  const res = await fetch(`https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(c.accountId)}`, {
    method: "POST",
    headers: { Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString("base64")}` },
    cache: "no-store",
  });
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; reason?: string; error?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Zoom refused the app's details (${body.reason ?? body.error ?? `HTTP ${res.status}`}). Check the Account ID, Client ID and Client Secret, and that the app is activated.`);
  }
  tokens.set(k, { token: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 300) * 1000 });
  return body.access_token;
}

async function call<T>(c: ZoomCreds, method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${await token(c)}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  if (!res.ok) {
    const msg = (data as { message?: string } | null)?.message ?? text.slice(0, 200);
    const hint = /scope/i.test(msg) ? " Add the meeting and user scopes to the Zoom app (Settings → Zoom → steps)." : "";
    throw new Error(`Zoom ${res.status}: ${msg}${hint}`);
  }
  return data as T;
}

export interface ZoomUser {
  id: string;
  email: string;
  first_name?: string;
  last_name?: string;
  type?: number;
}

/** Checks the app works and that the host email is a user of that Zoom account. */
export function getUser(c: ZoomCreds): Promise<ZoomUser> {
  return call<ZoomUser>(c, "GET", `/users/${encodeURIComponent(c.hostEmail)}`);
}

export interface ZoomMeeting {
  id: number;
  join_url: string;
  start_url?: string;
  start_time?: string;
  duration?: number;
}

const meetingSettings = {
  join_before_host: false, // people who join early wait for the interviewer to start it
  waiting_room: false,
  host_video: true,
  participant_video: true,
  mute_upon_entry: false,
  approval_type: 2, // no registration
  auto_recording: "none",
};

/** A scheduled meeting in the host's Zoom (shows in their Zoom app). */
export function createMeeting(c: ZoomCreds, m: { topic: string; start: Date; minutes: number }): Promise<ZoomMeeting> {
  return call<ZoomMeeting>(c, "POST", `/users/${encodeURIComponent(c.hostEmail)}/meetings`, {
    topic: m.topic.slice(0, 190),
    type: 2,
    start_time: m.start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    duration: m.minutes,
    timezone: "Asia/Kolkata",
    settings: meetingSettings,
  });
}

/** Moves the meeting; the join link stays the same. */
export async function moveMeeting(c: ZoomCreds, meetingId: string, m: { start: Date; minutes: number }): Promise<void> {
  await call<void>(c, "PATCH", `/meetings/${encodeURIComponent(meetingId)}`, {
    start_time: m.start.toISOString().replace(/\.\d{3}Z$/, "Z"),
    duration: m.minutes,
    timezone: "Asia/Kolkata",
  });
}

export async function deleteMeeting(c: ZoomCreds, meetingId: string): Promise<void> {
  try {
    await call<void>(c, "DELETE", `/meetings/${encodeURIComponent(meetingId)}`);
  } catch (e) {
    if (!/\b404\b|3001/.test(e instanceof Error ? e.message : String(e))) throw e; // already gone is fine
  }
}

// ---------------------------------------------------------------- connections

export interface ZoomConnectionRow {
  interviewer_id: number;
  account_id: string;
  client_id: string;
  client_secret_enc: string;
  host_email: string;
  zoom_user_id: string | null;
  connected_at: string;
  last_ok_at: string | null;
  last_error: string | null;
}

export const toCreds = (r: ZoomConnectionRow): ZoomCreds => ({
  accountId: r.account_id,
  clientId: r.client_id,
  clientSecret: decryptSecret(r.client_secret_enc),
  hostEmail: r.host_email,
});

/** Every interviewer's Zoom (server only). Empty when 0025_zoom.sql hasn't been run. */
export async function loadZoomConnections(db: SupabaseClient): Promise<Map<number, ZoomConnectionRow>> {
  const { data, error } = await db.from("zoom_connections").select("*");
  if (error) return new Map();
  return new Map((data ?? []).map((r) => [Number(r.interviewer_id), r as ZoomConnectionRow]));
}
