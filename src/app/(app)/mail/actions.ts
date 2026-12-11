"use server";

/**
 * Mail section actions. They run only on the server, as the logged-in person (Row Level Security applies),
 * and only for people allowed to send email. Sending goes through the Apps Script web app (lib/mail/apps-script.ts).
 */
import { revalidatePath } from "next/cache";
import { createClient, getCurrentProfile, type CurrentProfile } from "@/lib/supabase/server";
import { normaliseEmail } from "@/lib/naukri/clean";
import type { Role } from "@/lib/candidates/types";
import { coerceDraft, defaultDraft, draftProblems, type MailDraft } from "@/lib/mail/draft";
import { loiFileName, loiProblems } from "@/lib/mail/loi";
import { renderLoiPdf } from "@/lib/mail/loi-pdf";
import { renderWelcome } from "@/lib/mail/welcome";
import { renderNameImage } from "@/lib/mail/name-image";
import { nameImageFile, publicAppUrl } from "@/lib/mail/name-link";
import { emailAssetBaseUrl, PREVIEW_ASSET_BASE, testAddresses, welcomeTemplate } from "@/lib/mail/server";
import { mailerStatus, sendViaAppsScript, type MailerStatus } from "@/lib/mail/apps-script";

const NO_PUBLIC_URL =
  "The email's name picture needs a public address for this dashboard. On Vercel that's automatic; on a laptop, start a tunnel and set PUBLIC_APP_URL (README → Mail setup → Testing on a laptop).";

type Fail = { ok: false; error: string };

async function sender(): Promise<CurrentProfile | null> {
  const me = await getCurrentProfile();
  return me?.can_send_email ? me : null;
}
const DENIED: Fail = { ok: false, error: "Only admins, and people an admin has allowed, can use the Mail section." };

interface CandidateRecord {
  id: string;
  name: string;
  role: Role;
  email: string | null;
  current_location: string | null;
}

async function loadCandidate(supabase: Awaited<ReturnType<typeof createClient>>, id: string): Promise<CandidateRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await supabase.from("candidates").select("id, name, role, email, current_location").eq("id", id).maybeSingle();
  return (data as CandidateRecord | null) ?? null;
}

// ------------------------------------------------------------------ previews

/** The email as it will look, with [labels] where details are still missing. Nothing is sent. */
export async function previewWelcomeEmail(
  candidateId: string,
  rawDraft: unknown,
): Promise<{ ok: true; html: string; subject: string; problems: string[] } | Fail> {
  const me = await sender();
  if (!me) return DENIED;
  const supabase = await createClient();
  const c = await loadCandidate(supabase, candidateId);
  if (!c) return { ok: false, error: "Candidate not found." };
  const draft = coerceDraft(rawDraft, defaultDraft(c, me.full_name), c.role);
  try {
    const name = await renderNameImage(draft.email.fullName || "[Full name]");
    const r = renderWelcome(welcomeTemplate(), draft.email, PREVIEW_ASSET_BASE, {
      preview: true,
      nameImage: { src: `data:image/png;base64,${name.png.toString("base64")}`, width: name.width, height: name.height },
    });
    return { ok: true, html: r.html, subject: r.subject, problems: draftProblems(draft) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** The LOI PDF (base64) for the preview. */
export async function previewLoi(candidateId: string, rawDraft: unknown): Promise<{ ok: true; base64: string; fileName: string } | Fail> {
  const me = await sender();
  if (!me) return DENIED;
  const supabase = await createClient();
  const c = await loadCandidate(supabase, candidateId);
  if (!c) return { ok: false, error: "Candidate not found." };
  const draft = coerceDraft(rawDraft, defaultDraft(c, me.full_name), c.role);
  const problems = loiProblems(draft.loi);
  if (problems.length) return { ok: false, error: problems.join("; ") };
  try {
    const pdf = await renderLoiPdf(c.role, draft.loi);
    return { ok: true, base64: pdf.toString("base64"), fileName: loiFileName(draft.loi) };
  } catch (e) {
    return { ok: false, error: `Couldn't make the LOI: ${e instanceof Error ? e.message : String(e)}` };
  }
}

// ------------------------------------------------------------------ drafts

export async function saveMailDraft(candidateId: string, rawDraft: unknown): Promise<{ ok: true } | Fail> {
  const me = await sender();
  if (!me) return DENIED;
  const supabase = await createClient();
  const c = await loadCandidate(supabase, candidateId);
  if (!c) return { ok: false, error: "Candidate not found." };
  const draft = coerceDraft(rawDraft, defaultDraft(c, me.full_name), c.role);
  const { error } = await supabase.from("mail_drafts").upsert({ candidate_id: c.id, details: draft });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/mail");
  return { ok: true };
}

// ------------------------------------------------------------------ sending

export type SendResult = { ok: true; message: string; mode: "test" | "real" | "resend" } | Fail;

/**
 * Sends the welcome email (with the LOI attached if ticked) for one candidate.
 *  • mode "test": goes to `testTo` (one of testAddresses(): the sender's own email by default) with "[TEST]" in the
 *    subject; the candidate is not marked.
 *  • mode "real": goes to the candidate. Refused if a real email was already sent, unless `resend` is true.
 * `draft` (optional) is saved first; without it the saved draft is used (e.g. "Send to selected" on the list).
 */
export async function sendWelcomeEmail(input: { candidateId: string; mode: "test" | "real"; resend?: boolean; draft?: unknown; testTo?: string }): Promise<SendResult> {
  const me = await sender();
  if (!me) return DENIED;
  const allowedTests = testAddresses(me.email);
  const testTo = input.testTo ? allowedTests.find((a) => a.toLowerCase() === input.testTo!.trim().toLowerCase()) : allowedTests[0];
  if (input.mode === "test" && !testTo) return { ok: false, error: "Tests can only go to your own email or the test addresses set up for the Mail page." };
  const supabase = await createClient();
  const c = await loadCandidate(supabase, input.candidateId);
  if (!c) return { ok: false, error: "Candidate not found (or you can't see them)." };

  // 1. The details: from the form (saved as the draft) or the saved draft.
  const fallback = defaultDraft(c, me.full_name);
  let draft: MailDraft;
  if (input.draft !== undefined) {
    draft = coerceDraft(input.draft, fallback, c.role);
    const { error } = await supabase.from("mail_drafts").upsert({ candidate_id: c.id, details: draft });
    if (error) return { ok: false, error: `Couldn't save the details: ${error.message}` };
  } else {
    const { data } = await supabase.from("mail_drafts").select("details").eq("candidate_id", c.id).maybeSingle();
    if (!data) return { ok: false, error: `${c.name}: no saved details yet. Open them on the Mail page and fill them in.` };
    draft = coerceDraft(data.details, fallback, c.role);
  }
  const problems = draftProblems(draft);
  if (problems.length) return { ok: false, error: `${c.name}: ${problems.join("; ")}` };
  // Mail apps load the name picture from this dashboard, so it needs a public address (automatic on Vercel).
  const appUrl = publicAppUrl();
  if (!appUrl) return { ok: false, error: NO_PUBLIC_URL };

  // 2. Real sends: only once, unless it's a resend.
  let mode: "test" | "real" | "resend" = input.mode;
  if (input.mode === "real") {
    const { data: prior } = await supabase
      .from("candidate_emails")
      .select("created_at")
      .eq("candidate_id", c.id)
      .eq("kind", "welcome")
      .neq("mode", "test")
      .eq("status", "sent")
      .order("created_at", { ascending: false })
      .limit(1);
    if (prior?.length) {
      if (!input.resend) return { ok: false, error: `${c.name} already got this email. Use Resend to send it again.` };
      mode = "resend";
    }
    // The address typed in becomes the candidate's email in the tracker, so the record and the email agree.
    const to = draft.email.to.trim();
    if (normaliseEmail(to) !== normaliseEmail(c.email)) {
      const { error } = await supabase.from("candidates").update({ email: to, email_norm: normaliseEmail(to) }).eq("id", c.id);
      if (error) return { ok: false, error: `Couldn't update ${c.name}'s email in the tracker: ${error.message}` };
    }
  }

  // 3. Build the email (and the LOI).
  const isTest = mode === "test";
  const to = isTest ? testTo! : draft.email.to.trim();
  const cc = isTest ? "" : draft.email.cc.trim();
  // The name picture is drawn by this dashboard when the email is opened (signed link, nothing stored).
  let rendered;
  try {
    const nameImage = await renderNameImage(draft.email.fullName);
    const src = `${appUrl}/mail-name/${nameImageFile(draft.email.fullName.trim().replace(/\s+/g, " "))}`;
    rendered = renderWelcome(welcomeTemplate(), draft.email, emailAssetBaseUrl(), {
      nameImage: { src, width: nameImage.width, height: nameImage.height },
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  const subject = `${isTest ? "[TEST] " : ""}${rendered.subject}`;
  const attachments = [];
  if (draft.attachLoi) {
    try {
      const pdf = await renderLoiPdf(c.role, draft.loi);
      attachments.push({ name: loiFileName(draft.loi), mimeType: "application/pdf", base64: pdf.toString("base64") });
    } catch (e) {
      return { ok: false, error: `Couldn't make the LOI: ${e instanceof Error ? e.message : String(e)}` };
    }
  }

  // 4. Send, then record the outcome either way.
  const result = await sendViaAppsScript({
    to,
    cc,
    subject,
    html: rendered.html,
    text: rendered.text,
    attachments,
  });
  const { error: logError } = await supabase.from("candidate_emails").insert({
    candidate_id: c.id,
    candidate_name: c.name,
    role: c.role,
    mode,
    to_address: to,
    cc: cc || null,
    subject,
    details: draft,
    loi_attached: draft.attachLoi,
    status: result.ok ? "sent" : "failed",
    message_id: result.ok ? result.messageId : null,
    error: result.ok ? null : result.error.slice(0, 1000),
  });
  revalidatePath("/mail");
  revalidatePath(`/mail/${c.id}`);

  if (!result.ok) return { ok: false, error: result.error };
  const left = result.remainingQuota !== null ? ` · ${result.remainingQuota} emails left today` : "";
  const saved = logError ? ` (but it wasn't saved in the log: ${logError.message})` : "";
  return {
    ok: true,
    mode,
    message: isTest ? `Test sent to ${to}${left}${saved}` : `${mode === "resend" ? "Sent again" : "Sent"} to ${c.name} (${to})${left}${saved}`,
  };
}

/** Is the mail service reachable, which account sends, and how many emails are left today. */
export async function checkMailService(): Promise<MailerStatus> {
  const me = await sender();
  if (!me) return { ok: false, error: DENIED.error };
  return mailerStatus();
}
