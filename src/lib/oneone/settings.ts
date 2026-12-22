/**
 * Settings → 1:1 (release "Rose"). Saved in app_settings under the key "oneone".
 * Everything has a safe default: nothing is booked or sent until the switches are turned on.
 */
import type { Role } from "@/lib/naukri/types";

export interface OneOneCampaign {
  /** The AI Sensy API campaign name ("" = no WhatsApp for this role). */
  campaign: string;
  /** Used after "Rebook" (a no-show booked again). Same template values. "" = use `campaign`. */
  rebookCampaign: string;
  /** Used when a session moves to another time ("Reschedule", or moved on Day.Schedule). "" = use `campaign`. */
  rescheduleCampaign: string;
  /** The 1-hour reminder ("" = no reminder for this role). */
  reminderCampaign: string;
  /** Template variables of the reminder, in order (same placeholders as `params`). */
  reminderParams: string[];
  /** Header image of the template (https link to the image itself). "" = none. */
  mediaUrl: string;
  /**
   * Template variables, in order. Placeholders: {first_name} {name} {date_full} {time_short} {date}
   * {time} {day} {link} {interviewer} {role}.
   */
  params: string[];
}

export interface OneOneSettings {
  /** Where new 1:1s are made: Zoom meetings by the tracker (in-house) or Day.Schedule bookings. */
  provider: "zoom" | "dayschedule";
  /** Book 1:1s automatically. */
  bookingOn: boolean;
  /** Send the "your 1:1 is aligned" WhatsApp. */
  whatsappOn: boolean;
  /** Lowest test percentage that gets a 1:1. */
  minPercent: number;
  /** Only people who submitted the test after this moment (ISO, IST offset). Older ones are left alone. */
  since: string;
  /** Day.Schedule event per role. */
  resources: Record<Role, number>;
  /** Earliest a session may start after booking, in minutes. */
  leadMinutes: number;
  /** WhatsApps go out between these hours (IST); outside them they wait for the morning. */
  sendFromHour: number;
  sendToHour: number;
  /** At most this many bookings per sync call (the Apps Script calls again until all are done). */
  maxPerRun: number;
  /** The reminder goes out this many minutes before the session. */
  reminderMinutes: number;
  campaigns: Record<Role, OneOneCampaign>;
}

/** The last person booked before the automation was built submitted on 14 Dec 2026, 12:06 am IST. */
export const DEFAULT_SINCE = "2026-12-14T00:06:00+05:30";

/** htlb_1on1_aligned_*_final: "Dear {{1}} … scheduled for {{2}} at {{3}}" → Pratyush, 16 Dec 2026, 2:30 PM. */
export const DEFAULT_PARAMS = ["{first_name}", "{date_full}", "{time_short}"];

/** htlb_1on1_*_reminder: "Dear {{1}} … starts in about 1 hour, at {{2}}. Join here: {{3}}". */
export const DEFAULT_REMINDER_PARAMS = ["{first_name}", "{time_short}", "{link}"];

/** The 1-on-1 banners already in AI Sensy (Templates → media). */
export const DEFAULT_MEDIA = {
  HOS: "https://d3jt6ku4g6z5l8.cloudfront.net/IMAGE/6ae1c8043672a62c27ff22a9/27b0dc25-119a-461c-82f7-94da46eac9fb_HOS1on1Banner.png",
  ZBM: "https://d3jt6ku4g6z5l8.cloudfront.net/IMAGE/6ae1c8043672a62c27ff22a9/d454c8ca-838e-442c-a765-278b03d9d9c6_ZBM1on1Banner.png",
};

export const DEFAULT_ONEONE: OneOneSettings = {
  // Day.Schedule until an admin switches to Zoom in Settings → 1:1 (after testing a Zoom meeting).
  provider: "dayschedule",
  bookingOn: false,
  whatsappOn: false,
  minPercent: 50,
  since: DEFAULT_SINCE,
  resources: { HOS: 57893, ZBM: 58097 },
  leadMinutes: 60,
  sendFromHour: 9,
  sendToHour: 21,
  maxPerRun: 12,
  reminderMinutes: 60,
  campaigns: {
    HOS: { campaign: "", rebookCampaign: "", rescheduleCampaign: "", reminderCampaign: "", reminderParams: DEFAULT_REMINDER_PARAMS, mediaUrl: DEFAULT_MEDIA.HOS, params: DEFAULT_PARAMS },
    ZBM: { campaign: "", rebookCampaign: "", rescheduleCampaign: "", reminderCampaign: "", reminderParams: DEFAULT_REMINDER_PARAMS, mediaUrl: DEFAULT_MEDIA.ZBM, params: DEFAULT_PARAMS },
  },
};

const num = (v: unknown, d: number, min: number, max: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
};

function readCampaign(v: unknown, role: Role): OneOneCampaign {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const list = (x: unknown, d: string[]) => (Array.isArray(x) ? x.map((p) => String(p ?? "").slice(0, 200)).slice(0, 10) : d);
  const params = list(o.params, DEFAULT_PARAMS);
  const str = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
  return {
    campaign: str(o.campaign, 120),
    rebookCampaign: str(o.rebookCampaign, 120),
    rescheduleCampaign: str(o.rescheduleCampaign, 120),
    reminderCampaign: str(o.reminderCampaign, 120),
    reminderParams: list(o.reminderParams, DEFAULT_REMINDER_PARAMS),
    mediaUrl: typeof o.mediaUrl === "string" ? o.mediaUrl.trim().slice(0, 1000) : DEFAULT_MEDIA[role],
    params,
  };
}

export type WhatsAppKind = "aligned" | "rescheduled" | "rebooked";

/** The campaign for one kind of 1:1 message (falls back to the first-booking campaign). */
export function campaignFor(c: OneOneCampaign, kind: WhatsAppKind | null | undefined): string {
  if (kind === "rescheduled" && c.rescheduleCampaign) return c.rescheduleCampaign;
  if (kind === "rebooked" && c.rebookCampaign) return c.rebookCampaign;
  return c.campaign;
}

export const KIND_LABEL: Record<WhatsAppKind, string> = { aligned: "1:1 aligned", rescheduled: "1:1 rescheduled", rebooked: "1:1 rebooked" };

/** Reads the saved value (any shape) into complete settings. */
export function readOneOne(value: unknown): OneOneSettings {
  const o = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const res = (o.resources && typeof o.resources === "object" ? o.resources : {}) as Record<string, unknown>;
  const camps = (o.campaigns && typeof o.campaigns === "object" ? o.campaigns : {}) as Record<string, unknown>;
  const since = typeof o.since === "string" && !Number.isNaN(Date.parse(o.since)) ? o.since : DEFAULT_SINCE;
  const from = num(o.sendFromHour, DEFAULT_ONEONE.sendFromHour, 0, 23);
  const to = num(o.sendToHour, DEFAULT_ONEONE.sendToHour, 1, 24);
  return {
    provider: o.provider === "zoom" ? "zoom" : "dayschedule",
    bookingOn: o.bookingOn === true,
    whatsappOn: o.whatsappOn === true,
    minPercent: num(o.minPercent, DEFAULT_ONEONE.minPercent, 0, 100),
    since,
    resources: {
      HOS: Math.round(num(res.HOS, DEFAULT_ONEONE.resources.HOS, 1, 1e12)),
      ZBM: Math.round(num(res.ZBM, DEFAULT_ONEONE.resources.ZBM, 1, 1e12)),
    },
    leadMinutes: Math.round(num(o.leadMinutes, DEFAULT_ONEONE.leadMinutes, 0, 24 * 60)),
    sendFromHour: from,
    sendToHour: to > from ? to : DEFAULT_ONEONE.sendToHour,
    maxPerRun: Math.round(num(o.maxPerRun, DEFAULT_ONEONE.maxPerRun, 1, 40)),
    reminderMinutes: Math.round(num(o.reminderMinutes, DEFAULT_ONEONE.reminderMinutes, 15, 180)),
    campaigns: {
      HOS: camps.HOS ? readCampaign(camps.HOS, "HOS") : DEFAULT_ONEONE.campaigns.HOS,
      ZBM: camps.ZBM ? readCampaign(camps.ZBM, "ZBM") : DEFAULT_ONEONE.campaigns.ZBM,
    },
  };
}
