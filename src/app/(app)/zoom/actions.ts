"use server";

/**
 * Attach Zoom (release "Violet"). Each interviewer attaches their own Zoom account (a Server-to-Server
 * OAuth app made on it). Admins can attach for anyone; everyone else only for the interviewer their
 * login is linked to. Before saving, the tracker checks the details with Zoom and makes (and deletes)
 * a test meeting, so a connection that's shown as working really can make meetings.
 * Nothing secret ever goes back to the browser.
 */
import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/oneone/sync";
import { createMeeting, deleteMeeting, encryptSecret, getUser, toCreds, type ZoomConnectionRow, type ZoomCreds } from "@/lib/oneone/zoom";
import { readOneOne } from "@/lib/oneone/settings";
import { toIndianMobile } from "@/lib/naukri/clean";
import { sessionParams } from "@/lib/oneone/plan";
import { aiSensyKeySet, sendAiSensy } from "@/lib/whatsapp/aisensy";
import { campaignMedia } from "@/lib/whatsapp/campaigns";

type Fail = { ok: false; error: string };

export interface ZoomStatus {
  id: number;
  name: string;
  connected: boolean;
  hostEmail: string | null;
  connectedAt: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  /** This person may attach / remove it. */
  canEdit: boolean;
}

/** The interviewers this login may see (admins: all active ones; others: their own). */
async function allowed() {
  const me = await getCurrentProfile();
  if (!me) return { error: "Not signed in." } as const;
  const db = serviceClient();
  if (!db) return { error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." } as const;
  const { data: ivs } = await db.from("interviewers").select("id, name, is_active, profile_id").order("name");
  const all = (ivs ?? []) as { id: number; name: string; is_active: boolean; profile_id: string | null }[];
  const mine = new Set(all.filter((i) => i.profile_id === me.id || i.id === me.interviewer_id).map((i) => i.id));
  const list = me.is_admin ? all.filter((i) => i.is_active || mine.has(i.id)) : all.filter((i) => mine.has(i.id));
  return { me, db, list, mine } as const;
}

export async function zoomStatus(): Promise<{ ok: true; items: ZoomStatus[]; isAdmin: boolean; setupMissing: boolean } | Fail> {
  const a = await allowed();
  if ("error" in a) return { ok: false, error: a.error! };
  const { data, error } = await a.db.from("zoom_connections").select("interviewer_id, host_email, connected_at, last_ok_at, last_error");
  const rows = new Map((data ?? []).map((r) => [Number(r.interviewer_id), r]));
  return {
    ok: true,
    isAdmin: a.me.is_admin,
    setupMissing: !!error,
    items: a.list.map((i) => {
      const r = rows.get(i.id);
      return {
        id: i.id,
        name: i.name,
        connected: !!r,
        hostEmail: (r?.host_email as string | undefined) ?? null,
        connectedAt: (r?.connected_at as string | undefined) ?? null,
        lastOkAt: (r?.last_ok_at as string | undefined) ?? null,
        lastError: (r?.last_error as string | undefined) ?? null,
        canEdit: a.me.is_admin || a.mine.has(i.id),
      };
    }),
  };
}

const clean = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const EMAIL = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;

export async function attachZoom(input: { interviewerId: number; accountId: string; clientId: string; clientSecret: string; hostEmail: string }): Promise<{ ok: true; name: string; zoomName: string } | Fail> {
  const a = await allowed();
  if ("error" in a) return { ok: false, error: a.error! };
  const iv = a.list.find((i) => i.id === Number(input.interviewerId));
  if (!iv || !(a.me.is_admin || a.mine.has(iv.id))) return { ok: false, error: "You can only attach your own Zoom." };
  const creds: ZoomCreds = {
    accountId: clean(input.accountId, 100),
    clientId: clean(input.clientId, 100),
    clientSecret: clean(input.clientSecret, 200),
    hostEmail: clean(input.hostEmail, 200).toLowerCase(),
  };
  if (!creds.accountId || !creds.clientId || !creds.clientSecret) return { ok: false, error: "Fill in the Account ID, Client ID and Client Secret from the Zoom app's App Credentials page." };
  if (!EMAIL.test(creds.hostEmail)) return { ok: false, error: "Type the email you log in to Zoom with." };

  // 1. The app works and the email is a user of that Zoom account.
  let zoomName = creds.hostEmail;
  let zoomUserId: string | null = null;
  try {
    const u = await getUser(creds);
    zoomUserId = u.id;
    zoomName = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  // 2. It can make meetings: a test meeting tomorrow, deleted straight away.
  try {
    const m = await createMeeting(creds, { topic: "HTLB Tracker connection test (deleted automatically)", start: new Date(Date.now() + 86_400_000), minutes: 10 });
    await deleteMeeting(creds, String(m.id));
  } catch (e) {
    return { ok: false, error: `The details work, but Zoom didn't let the app make a meeting: ${e instanceof Error ? e.message : String(e)}` };
  }

  const { error } = await a.db.from("zoom_connections").upsert({
    interviewer_id: iv.id,
    account_id: creds.accountId,
    client_id: creds.clientId,
    client_secret_enc: encryptSecret(creds.clientSecret),
    host_email: creds.hostEmail,
    zoom_user_id: zoomUserId,
    connected_by: a.me.id,
    connected_at: new Date().toISOString(),
    last_ok_at: new Date().toISOString(),
    last_error: null,
  });
  if (error) return { ok: false, error: /zoom_connections/.test(error.message) ? "Run 0025_zoom.sql in Supabase first." : error.message };
  await a.db.from("activity_log").insert({ actor_id: a.me.id, action: "zoom_attached", details: { interviewer: iv.name, zoom: creds.hostEmail } }).then(() => undefined, () => undefined);
  revalidatePath("/zoom");
  revalidatePath("/settings");
  revalidatePath("/one-one");
  return { ok: true, name: iv.name, zoomName };
}

export async function removeZoom(input: { interviewerId: number }): Promise<{ ok: true } | Fail> {
  const a = await allowed();
  if ("error" in a) return { ok: false, error: a.error! };
  const iv = a.list.find((i) => i.id === Number(input.interviewerId));
  if (!iv || !(a.me.is_admin || a.mine.has(iv.id))) return { ok: false, error: "You can only remove your own Zoom." };
  const { error } = await a.db.from("zoom_connections").delete().eq("interviewer_id", iv.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/zoom");
  revalidatePath("/settings");
  return { ok: true };
}

/**
 * A test meeting in this interviewer's Zoom, nothing else: no candidate, no session, no booking.
 * Optional: the real "1:1 aligned" WhatsApp (HOS template) with this link to one test mobile.
 * Delete it afterwards with deleteTestMeeting (or from the Zoom app).
 */
export async function testZoomMeeting(input: { interviewerId: number; minutesFromNow: number; mobile?: string }): Promise<
  { ok: true; meetingId: string; joinUrl: string; start: string; whatsapp?: string } | Fail
> {
  const a = await allowed();
  if ("error" in a) return { ok: false, error: a.error! };
  const iv = a.list.find((i) => i.id === Number(input.interviewerId));
  if (!iv || !(a.me.is_admin || a.mine.has(iv.id))) return { ok: false, error: "You can only test your own Zoom." };
  const { data: row } = await a.db.from("zoom_connections").select("*").eq("interviewer_id", iv.id).maybeSingle();
  if (!row) return { ok: false, error: "Attach Zoom first." };
  const mins = Math.min(24 * 60, Math.max(2, Math.round(Number(input.minutesFromNow) || 15)));
  const start = new Date(Math.ceil((Date.now() + mins * 60_000) / 60_000) * 60_000);
  let meeting;
  try {
    meeting = await createMeeting(toCreds(row as ZoomConnectionRow), { topic: `HTLB TEST 1:1 · ${iv.name}`, start, minutes: 10 });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  await a.db.from("zoom_connections").update({ last_ok_at: new Date().toISOString(), last_error: null }).eq("interviewer_id", iv.id);

  let whatsapp: string | undefined;
  const mobile = toIndianMobile(input.mobile ?? "");
  if (input.mobile?.trim()) {
    if (!mobile) whatsapp = "Not sent: type a valid 10-digit mobile.";
    else if (!aiSensyKeySet()) whatsapp = "Not sent: AISENSY_API_KEY is missing in Vercel.";
    else {
      const { data: st } = await a.db.from("app_settings").select("value").eq("key", "oneone").maybeSingle();
      const camp = readOneOne(st?.value).campaigns.HOS;
      if (!camp.campaign) whatsapp = "Not sent: no HOS campaign in Settings → 1:1.";
      else {
        const params = sessionParams(camp.params, { name: a.me.full_name, start, link: meeting.join_url, interviewer: iv.name, role: "HOS" });
        const r = await sendAiSensy({ campaignName: camp.campaign, destination: `91${mobile}`, userName: a.me.full_name, templateParams: params, media: campaignMedia(camp), source: "HTLB Tracker Zoom test" });
        whatsapp = r.ok ? `Sent to +91 ${mobile}.` : `Not sent: ${r.error}`;
      }
    }
  }
  return { ok: true, meetingId: String(meeting.id), joinUrl: meeting.join_url, start: start.toISOString(), whatsapp };
}

export async function deleteTestMeeting(input: { interviewerId: number; meetingId: string }): Promise<{ ok: true } | Fail> {
  const a = await allowed();
  if ("error" in a) return { ok: false, error: a.error! };
  const iv = a.list.find((i) => i.id === Number(input.interviewerId));
  if (!iv || !(a.me.is_admin || a.mine.has(iv.id))) return { ok: false, error: "You can only delete your own test meeting." };
  if (!/^\d{6,15}$/.test(String(input.meetingId))) return { ok: false, error: "Invalid meeting." };
  // Only a meeting no 1:1 uses.
  const { data: used } = await a.db.from("one_one_sessions").select("id").eq("zoom_meeting_id", String(input.meetingId)).limit(1);
  if (used?.length) return { ok: false, error: "That meeting belongs to a real 1:1." };
  const { data: row } = await a.db.from("zoom_connections").select("*").eq("interviewer_id", iv.id).maybeSingle();
  if (!row) return { ok: false, error: "Attach Zoom first." };
  try {
    await deleteMeeting(toCreds(row as ZoomConnectionRow), String(input.meetingId));
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return { ok: true };
}
