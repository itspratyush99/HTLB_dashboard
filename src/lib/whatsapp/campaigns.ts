/**
 * WhatsApp (AI Sensy) campaigns, as set up in Settings → WhatsApp (app_settings "aisensy_campaigns").
 *
 * Each entry points to one "API campaign" that is live in AI Sensy (Campaigns → + Launch → API Campaign,
 * one approved template each). `forTag` links it to a Shortlisted tag group for the daily routine:
 *
 *   No tag → 72h message → tag becomes 72h
 *   72h    → 48h message → 48h
 *   48h    → 24h message → 24h
 *   24h    → final message → Hold
 *
 * After a send, everyone AI Sensy accepted moves on to the next tag automatically, but only when the
 * campaign is linked to their current tag (so a general message never moves anyone's tag).
 *
 * `role` lets ZBM and HOS use different templates for the same step: a ZBM campaign goes only to ZBM
 * candidates, a HOS campaign only to HOS; a campaign without a role goes to both.
 */
import { toIndianMobile } from "@/lib/naukri/clean";

export const CAMPAIGNS_KEY = "aisensy_campaigns";

export type CampaignRole = "ZBM" | "HOS";

export interface WhatsAppCampaign {
  id: string;
  label: string; // shown in the tracker, e.g. "72h reminder"
  campaign: string; // the API campaign name exactly as in AI Sensy
  forTag: string | null; // "No tag", "72h", "48h", "24h", "Hold" or null (any selection)
  role: CampaignRole | null; // only for ZBM or only for HOS; null = both
  params: string[]; // one per {{n}} in the template: tokens like {first_name} or fixed text
  mediaUrl: string; // header image, only for templates with an image header: a public https link ("" = none)
}

/** Values the template's {{1}}, {{2}}… can be filled with. */
export const PARAM_TOKENS: { token: string; label: string }[] = [
  { token: "{first_name}", label: "First name" },
  { token: "{name}", label: "Full name" },
  { token: "{role}", label: "Role (ZBM / HOS)" },
  { token: "{interviewer}", label: "Interviewer" },
  { token: "{stage}", label: "Stage" },
];

export const DEFAULT_CAMPAIGNS: WhatsAppCampaign[] = [
  { id: "c72", label: "72h reminder", campaign: "", forTag: "No tag", role: null, params: ["{first_name}"], mediaUrl: "" },
  { id: "c48", label: "48h reminder", campaign: "", forTag: "72h", role: null, params: ["{first_name}"], mediaUrl: "" },
  { id: "c24", label: "24h reminder", campaign: "", forTag: "48h", role: null, params: ["{first_name}"], mediaUrl: "" },
  { id: "cfinal", label: "Final reminder", campaign: "", forTag: "24h", role: null, params: ["{first_name}"], mediaUrl: "" },
];

const str = (v: unknown) => (typeof v === "string" ? v : "");

/** Reads the saved setting; anything malformed falls back to the defaults. */
export function readCampaigns(value: unknown): WhatsAppCampaign[] {
  if (!Array.isArray(value)) return DEFAULT_CAMPAIGNS;
  const out: WhatsAppCampaign[] = [];
  const ids = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    let id = str(r.id).trim() || `c${out.length + 1}`;
    while (ids.has(id)) id += "x";
    ids.add(id);
    out.push({
      id,
      label: str(r.label).trim() || str(r.campaign).trim() || "Campaign",
      campaign: str(r.campaign).trim(),
      forTag: str(r.forTag).trim() || null,
      role: r.role === "ZBM" || r.role === "HOS" ? r.role : null,
      params: Array.isArray(r.params) ? r.params.map((p) => str(p)).slice(0, 10) : [],
      mediaUrl: str(r.mediaUrl).trim(),
    });
  }
  return out;
}

/**
 * Problem with a header image link, or null when it's fine (or empty).
 * AI Sensy downloads the image from the link for every message, so it must be public and direct.
 */
export function mediaUrlProblem(url: string): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "isn't a web link";
  }
  if (u.protocol !== "https:") return "must start with https://";
  if (/(^|\.)(drive|docs)\.google\.com$/.test(u.hostname)) return "is a Google Drive page, not the image itself (AI Sensy can't download it)";
  return null;
}

/** The `media` part of an AI Sensy send, when the campaign has a header image. */
export function campaignMedia(c: Pick<WhatsAppCampaign, "mediaUrl">): { url: string; filename: string } | undefined {
  if (!c.mediaUrl || mediaUrlProblem(c.mediaUrl)) return undefined;
  const last = decodeURIComponent(new URL(c.mediaUrl).pathname.split("/").pop() || "");
  return { url: c.mediaUrl, filename: /\.[a-z0-9]{2,5}$/i.test(last) ? last : "image.jpg" };
}

/** Campaigns that can be used (have an AI Sensy campaign name). */
export const usableCampaigns = (list: WhatsAppCampaign[]) => list.filter((c) => c.campaign);

/** True when the campaign may be sent to candidates of this role. */
export const campaignFitsRole = (c: WhatsAppCampaign, role: string | null | undefined) => !c.role || c.role === role;

/**
 * The campaign linked to a tag group ("No tag", "72h"…) for one role, if any.
 * A campaign made for that role wins over one for both roles.
 */
export function campaignForTag(list: WhatsAppCampaign[], tag: string | null | undefined, role?: string | null): WhatsAppCampaign | undefined {
  if (tag === undefined) return undefined;
  const linked = usableCampaigns(list).filter((c) => c.forTag === (tag ?? "No tag") && campaignFitsRole(c, role));
  return linked.find((c) => c.role && c.role === role) ?? linked.find((c) => !c.role);
}

/** Settings check: one campaign per tag group and role. Returns a message, or null when fine. */
export function campaignConflict(list: WhatsAppCampaign[]): string | null {
  // A ZBM- or HOS-only campaign may sit next to a "both roles" one for the same tag (it wins for its role);
  // two campaigns of the same kind for the same tag may not.
  const seen = new Set<string>();
  for (const c of usableCampaigns(list)) {
    if (!c.forTag) continue;
    const key = `${c.forTag}|${c.role ?? "both"}`;
    if (seen.has(key)) {
      return `Two ${c.role ? `${c.role} ` : ""}campaigns are linked to ${c.forTag}. Link each tag group to one campaign${c.role ? " per role" : ""}.`;
    }
    seen.add(key);
  }
  return null;
}

export interface ParamPerson {
  name: string;
  role?: string | null;
  interviewer_name?: string | null;
  stage_name?: string | null;
}

/** "Rahul kumar SHARMA" → "Rahul". Initials like "K." are skipped when a longer name follows. */
export function firstName(full: string): string {
  const parts = full.trim().replace(/\s+/g, " ").split(" ").filter(Boolean);
  const pick = parts.find((p) => p.replace(/\./g, "").length > 1) ?? parts[0] ?? "";
  if (!pick) return "";
  return pick.charAt(0).toUpperCase() + pick.slice(1).toLowerCase();
}

/** Fills the template parameters for one person. Empty values become "-" (AI Sensy rejects blanks). */
export function fillParams(params: string[], p: ParamPerson): string[] {
  const values: Record<string, string> = {
    "{first_name}": firstName(p.name),
    "{name}": p.name.trim().replace(/\s+/g, " "),
    "{role}": p.role ?? "",
    "{interviewer}": p.interviewer_name ?? "",
    "{stage}": p.stage_name ?? "",
  };
  return params.map((t) => {
    const v = t.replace(/\{(first_name|name|role|interviewer|stage)\}/g, (m) => values[m] ?? "").trim();
    return v || "-";
  });
}

export interface SendCandidate extends ParamPerson {
  id: string;
  primary_phone: string | null;
}

export interface SendPlan<T extends SendCandidate = SendCandidate> {
  send: (T & { destination: string })[];
  skipped: { id: string; name: string; reason: "invalid phone" | "duplicate mobile"; detail: string }[];
}

/** Who gets a message: a valid Indian mobile, once per number. Destination = 91 + 10 digits. */
export function planSend<T extends SendCandidate>(people: T[]): SendPlan<T> {
  const seen = new Map<string, string>();
  const plan: SendPlan<T> = { send: [], skipped: [] };
  for (const p of people) {
    const mobile = toIndianMobile(p.primary_phone ?? "");
    if (!mobile) {
      plan.skipped.push({ id: p.id, name: p.name, reason: "invalid phone", detail: p.primary_phone || "no mobile" });
      continue;
    }
    if (seen.has(mobile)) {
      plan.skipped.push({ id: p.id, name: p.name, reason: "duplicate mobile", detail: `same as ${seen.get(mobile)}` });
      continue;
    }
    seen.set(mobile, p.name);
    plan.send.push({ ...p, destination: `91${mobile}` });
  }
  return plan;
}
