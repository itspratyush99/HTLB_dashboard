"use server";

/**
 * WhatsApp sends through AI Sensy. They run only on the server, as the logged-in person (Row Level Security
 * applies), and only for full team members (not interviewer logins). The AI Sensy key stays on the server.
 */
import { createClient, getCurrentProfile, type CurrentProfile } from "@/lib/supabase/server";
import { toIndianMobile } from "@/lib/naukri/clean";
import { aiSensyKeySet, mapLimit, sendAiSensy } from "@/lib/whatsapp/aisensy";
import { CAMPAIGNS_KEY, campaignFitsRole, campaignMedia, fillParams, planSend, readCampaigns, type WhatsAppCampaign } from "@/lib/whatsapp/campaigns";

type Fail = { ok: false; error: string };
const DENIED: Fail = { ok: false, error: "Only full team members can send WhatsApp messages." };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Candidates per call. The browser sends a big group in parts and shows progress. */
const MAX_PER_CALL = 25;

async function teamMember(): Promise<CurrentProfile | null> {
  const me = await getCurrentProfile();
  return me && (me.is_admin || me.access === "full") ? me : null;
}

async function loadCampaign(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<WhatsAppCampaign | null> {
  const { data } = await supabase.from("app_settings").select("value").eq("key", CAMPAIGNS_KEY).maybeSingle();
  const c = readCampaigns(data?.value).find((x) => x.id === id);
  return c && c.campaign ? c : null;
}

/** What Settings → WhatsApp shows: whether the two Vercel settings are there, and the webhook address. */
export async function whatsAppSetup(): Promise<{ ok: true; keySet: boolean; secretSet: boolean; serviceKeySet: boolean; webhookUrl: string } | Fail> {
  if (!(await teamMember())) return DENIED;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "htlb-dashboard.vercel.app";
  return {
    ok: true,
    keySet: aiSensyKeySet(),
    secretSet: !!process.env.AISENSY_WEBHOOK_SECRET?.trim(),
    serviceKeySet: !!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
    webhookUrl: `https://${host}/api/aisensy/webhook`,
  };
}

export interface SendOutcome {
  id: string;
  ok: boolean;
  error?: string;
}

/**
 * Sends one campaign to up to 25 candidates (the dialog splits bigger groups). Every attempt is saved in
 * whatsapp_messages (sent or failed); sends also go to the Activity Log and each candidate's history.
 */
export async function sendWhatsApp(input: { ids: string[]; campaignId: string; batchId: string }): Promise<{ ok: true; results: SendOutcome[] } | Fail> {
  const me = await teamMember();
  if (!me) return DENIED;
  if (!aiSensyKeySet()) return { ok: false, error: "AI Sensy isn't connected yet: AISENSY_API_KEY is missing in Vercel (Settings → WhatsApp explains how)." };
  const ids = [...new Set((input.ids ?? []).filter((id) => UUID.test(id)))];
  if (!ids.length) return { ok: false, error: "No candidates to send to." };
  if (ids.length > MAX_PER_CALL) return { ok: false, error: `At most ${MAX_PER_CALL} candidates per call.` };
  if (!UUID.test(input.batchId ?? "")) return { ok: false, error: "Invalid send id." };

  const supabase = await createClient();
  const campaign = await loadCampaign(supabase, input.campaignId);
  if (!campaign) return { ok: false, error: "That campaign isn't set up any more. Check Settings → WhatsApp." };

  const { data, error } = await supabase.rpc("candidates_for_export", { p_ids: ids });
  if (error) return { ok: false, error: error.message };
  type Row = { id: string; role: string; name: string; primary_phone: string | null; stage_name: string; interviewer_name: string | null; tag_name: string | null; stage_id: number };
  const rows = (data ?? []) as Row[];
  const { data: def } = await supabase.from("stages").select("id").eq("is_default", true).maybeSingle();
  // A ZBM-only campaign never goes to HOS candidates (and the other way round).
  const wrongRole = rows.filter((r) => !campaignFitsRole(campaign, r.role));
  const plan = planSend(rows.filter((r) => campaignFitsRole(campaign, r.role)));

  const results: SendOutcome[] = plan.skipped.map((s) => ({ id: s.id, ok: false, error: s.reason === "invalid phone" ? `No valid mobile (${s.detail})` : `Duplicate mobile (${s.detail})` }));
  for (const r of wrongRole) results.push({ id: r.id, ok: false, error: `Not sent: ${campaign.label} is for ${campaign.role} only` });
  const found = new Set(rows.map((r) => r.id));
  for (const id of ids) if (!found.has(id)) results.push({ id, ok: false, error: "Candidate not found" });

  const media = campaignMedia(campaign);
  const sent = await mapLimit(plan.send, 5, async (p) => {
    const params = fillParams(campaign.params, p);
    const r = await sendAiSensy({ campaignName: campaign.campaign, destination: p.destination, userName: p.name.trim() || "Candidate", templateParams: params, media });
    return { p, params, r };
  });

  const records = sent.map(({ p, params, r }) => ({
    candidate_id: p.id,
    candidate_name: p.name,
    role: p.role,
    destination: p.destination,
    campaign: campaign.campaign,
    campaign_label: campaign.label,
    template_params: params,
    from_tag: p.stage_id === def?.id ? (p.tag_name ?? "No tag") : null,
    batch_id: input.batchId,
    status: r.ok ? "sent" : "failed",
    error: r.ok ? null : r.error,
  }));
  if (records.length) {
    const { error: saveError } = await supabase.from("whatsapp_messages").insert(records);
    if (saveError) {
      // The messages went out; say so plainly rather than pretending they failed.
      const n = records.filter((x) => x.status === "sent").length;
      return { ok: false, error: `${n} message${n === 1 ? " was" : "s were"} sent, but saving the record failed: ${saveError.message}` };
    }
  }
  for (const { p, r } of sent) results.push(r.ok ? { id: p.id, ok: true } : { id: p.id, ok: false, error: r.error });
  return { ok: true, results };
}

/** Sends a campaign to one number (yours) to check the template. Nothing is saved against a candidate. */
export async function sendWhatsAppTest(input: { campaignId: string; mobile: string }): Promise<{ ok: true; to: string } | Fail> {
  const me = await teamMember();
  if (!me) return DENIED;
  if (!aiSensyKeySet()) return { ok: false, error: "AISENSY_API_KEY is missing in Vercel." };
  const mobile = toIndianMobile(input.mobile ?? "");
  if (!mobile) return { ok: false, error: "Type a valid 10-digit Indian mobile number." };
  const supabase = await createClient();
  const campaign = await loadCampaign(supabase, input.campaignId);
  if (!campaign) return { ok: false, error: "Save the campaign with its AI Sensy name first." };
  const r = await sendAiSensy({
    campaignName: campaign.campaign,
    destination: `91${mobile}`,
    userName: me.full_name || "Test",
    media: campaignMedia(campaign),
    templateParams: fillParams(campaign.params, { name: me.full_name || "Test", role: campaign.role ?? "ZBM", interviewer_name: me.full_name, stage_name: "Shortlisted" }),
  });
  return r.ok ? { ok: true, to: `+91 ${mobile}` } : r;
}
