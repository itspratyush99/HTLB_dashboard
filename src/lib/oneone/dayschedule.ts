/**
 * Day.Schedule REST API (https://api.dayschedule.com/v1, key as the apiKey query parameter).
 * The key comes from DAYSCHEDULE_API_KEY in Vercel and never reaches the browser or the logs.
 */
import "server-only";
import type { Availability } from "./plan";

const BASE = (process.env.DAYSCHEDULE_API_URL?.trim() || "https://api.dayschedule.com/v1").replace(/\/+$/, "");
export const dayScheduleKeySet = () => !!process.env.DAYSCHEDULE_API_KEY?.trim();

export interface DsBooking {
  booking_id: number;
  resource_id?: number | null;
  user_id?: number | null;
  host?: { user_id?: number; name?: string } | null;
  resource?: { resource_id?: number | string } | null;
  subject?: string;
  start_at: string;
  end_at?: string;
  status?: string;
  location?: { join_url?: string | null } | null;
  invitees?: { email?: string | null; name?: string; phone?: string | null }[];
  reschedules?: { rescheduled_at?: string | null }[];
}

function hide(text: string) {
  const key = process.env.DAYSCHEDULE_API_KEY?.trim();
  return (key ? text.split(key).join("[key]") : text).replace(/\s+/g, " ").trim().slice(0, 240);
}

async function call<T>(method: "GET" | "POST" | "PATCH" | "PUT", path: string, query: Record<string, string | number | undefined> = {}, body?: unknown): Promise<T> {
  const key = process.env.DAYSCHEDULE_API_KEY?.trim();
  if (!key) throw new Error("DAYSCHEDULE_API_KEY is not set in Vercel.");
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("apiKey", key);
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(url, {
      method,
      headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
      cache: "no-store",
    });
    const text = await res.text();
    if (!res.ok) {
      let msg = text;
      try {
        const j = JSON.parse(text) as Record<string, unknown>;
        msg = String(j.message ?? j.error ?? text);
      } catch {
        /* plain text */
      }
      if (res.status === 401 || res.status === 403) throw new Error(`Day.Schedule refused the API key (${res.status}). Check DAYSCHEDULE_API_KEY in Vercel.`);
      throw new Error(`Day.Schedule ${res.status}: ${hide(msg)}`);
    }
    return (text ? JSON.parse(text) : {}) as T;
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("Day.Schedule didn't answer within 20 seconds.");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** Free slots of one event between two dates (YYYY-MM-DD), in IST. */
export function getAvailability(resourceId: number, start: string, end: string) {
  return call<Availability>("GET", `/availability/${resourceId}`, { start, end, time_zone: "Asia/Kolkata" });
}

const listOf = (r: unknown): DsBooking[] => {
  if (Array.isArray(r)) return r as DsBooking[];
  const o = r as { result?: unknown; data?: unknown; bookings?: unknown };
  return (Array.isArray(o?.result) ? o.result : Array.isArray(o?.data) ? o.data : Array.isArray(o?.bookings) ? o.bookings : []) as DsBooking[];
};

/** Bookings with this invitee email from `since` (YYYY-MM-DD) on. */
export async function findBookingsByEmail(email: string, since: string): Promise<DsBooking[]> {
  const r = await call<unknown>("GET", "/bookings", { email, start_at: since, limit: 20 });
  return listOf(r);
}

/** One page of bookings that start between two dates (YYYY-MM-DD), any status. */
export async function listBookings(a: { start: string; end: string; offset: number; limit: number }): Promise<DsBooking[]> {
  const r = await call<unknown>("GET", "/bookings", { start_at: a.start, end_at: a.end, offset: a.offset, limit: a.limit });
  return listOf(r);
}

export function getBooking(id: number) {
  return call<DsBooking>("GET", `/bookings/${id}`);
}

/** Books one session for one candidate with one host. The Zoom link is made a few seconds later. */
export function createBooking(a: { resourceId: number; hostUserId: number; start: string; minutes: number; name: string; email: string; phone: string }) {
  const start = new Date(a.start);
  const minutes = a.minutes > 0 ? a.minutes : 10;
  return call<DsBooking>("POST", "/bookings", {}, {
    resource: { resource_id: a.resourceId },
    host: { user_id: a.hostUserId },
    start_at: start.toISOString(),
    // Day.Schedule needs the end (or the length) of the session.
    end_at: new Date(start.getTime() + minutes * 60_000).toISOString(),
    duration: minutes,
    time_zone: "Asia/Kolkata",
    location: { type: "zoom" },
    source: "api",
    invitees: [
      {
        name: a.name.slice(0, 64),
        email: a.email,
        phone: `+91${a.phone}`,
        status: "confirmed",
        questions: [
          { type: "text", name: "name", label: "Name", value: a.name },
          { type: "email", name: "email", label: "Email address", value: a.email },
          { type: "tel", name: "mobile", label: "Mobile", value: `+91 ${a.phone}` },
        ],
      },
    ],
  });
}

/** Moves a booking to a new time, same host and Zoom link. Day.Schedule emails the new time to everyone. */
export function rescheduleBooking(id: number, a: { start: string; end: string; reason: string }) {
  return call<DsBooking>("PATCH", `/bookings/${id}/reschedule`, {}, {
    start_at: new Date(a.start).toISOString(),
    end_at: new Date(a.end).toISOString(),
    reschedule_reason: a.reason.slice(0, 500),
    notify_all: true,
  });
}

/** Our two events: a booking of either counts as a 1:1. */
export const isOneOneBooking = (b: DsBooking, resources: number[]) => {
  const rid = Number(b.resource_id ?? b.resource?.resource_id);
  return resources.includes(rid) || /1:1 Session/i.test(b.subject ?? "");
};

export const hostOf = (b: DsBooking) => Number(b.user_id ?? b.host?.user_id) || null;

/** Cancels a booking. Day.Schedule emails the person unless notify is false. */
export function cancelBooking(id: number, reason: string, notify = true) {
  return call<DsBooking>("PATCH", `/bookings/${id}/cancel`, {}, { cancel_reason: reason.slice(0, 500), notify_all: notify });
}

export interface DsSchedule {
  schedule_id: number;
  user_id: number;
  name: string;
  time_zone: string;
  is_default?: boolean | number | null;
  availability: { is_available: boolean; day: string; times: { start: string; end: string }[] }[];
}

/** The host's schedules (the default one decides when they can be booked). */
export async function listSchedules(userId: number): Promise<DsSchedule[]> {
  const r = await call<unknown>("GET", "/schedules", { user_id: userId, limit: 50 });
  const o = r as { result?: unknown; data?: unknown };
  const list = (Array.isArray(r) ? r : Array.isArray(o?.result) ? o.result : Array.isArray(o?.data) ? o.data : []) as DsSchedule[];
  return list.filter((s) => Number(s.user_id) === userId);
}

/**
 * Overwrites a schedule's hours, then marks it default again (Day.Schedule clears "default" on a
 * full update, and a host with no default schedule can't be booked at all).
 */
export async function putSchedule(s: DsSchedule) {
  await call<unknown>("PUT", `/schedules/${s.schedule_id}`, {}, {
    schedule_id: s.schedule_id,
    user_id: s.user_id,
    name: s.name,
    time_zone: s.time_zone || "Asia/Kolkata",
    availability: s.availability,
    is_default: true,
  });
  await call<unknown>("PATCH", `/schedules/${s.schedule_id}`, {}, { is_default: true });
}
