"use server";

/** Round 1 – JD & Assessment email: preview and send, from the HR account. Same permission as the rest of Mail. */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { createClient, getCurrentProfile } from "@/lib/supabase/server";
import type { Role } from "@/lib/candidates/types";
import { assessmentProblems, normaliseName, readEmailSettings, renderAssessment, type AssessmentDetails } from "@/lib/mail/assessment";
import { emailTemplate } from "@/lib/mail/layout";
import { renderNameImage } from "@/lib/mail/name-image";
import { nameImageFile, publicAppUrl } from "@/lib/mail/name-link";
import { emailAssetBaseUrl, PREVIEW_ASSET_BASE, testAddresses } from "@/lib/mail/server";
import { sendViaAppsScript } from "@/lib/mail/apps-script";

/** What the sender may change; the address and role always come from the candidate record. */
export type AssessmentInput = Pick<AssessmentDetails, "fullName" | "firstName" | "source" | "shortlistCode" | "senderName" | "senderTitle">;

type Fail = { ok: false; error: string };

async function load(candidateId: string, input: AssessmentInput) {
  const me = await getCurrentProfile();
  if (!me?.can_send_email) return { ok: false as const, error: "Only admins, and people an admin has allowed, can send email." };
  if (!/^[0-9a-f-]{36}$/i.test(candidateId)) return { ok: false as const, error: "Candidate not found." };
  const supabase = await createClient();
  const [cand, setting] = await Promise.all([
    supabase.from("candidates").select("id, name, role, email").eq("id", candidateId).maybeSingle(),
    supabase.from("app_settings").select("value").eq("key", "email_settings").maybeSingle(),
  ]);
  const c = cand.data as { id: string; name: string; role: Role; email: string | null } | null;
  if (!c) return { ok: false as const, error: "Candidate not found (or you can't see them)." };
  // Without 0019 the log can't record this email, so nothing may be sent.
  if (!setting.data) return { ok: false as const, error: "Run 0019_email_types.sql in Supabase → SQL Editor first." };
  const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200).trim() : "");
  const details: AssessmentDetails = {
    to: c.email?.trim() ?? "",
    role: c.role,
    fullName: str(input.fullName) || normaliseName(c.name),
    firstName: str(input.firstName),
    source: str(input.source),
    shortlistCode: str(input.shortlistCode),
    senderName: str(input.senderName),
    senderTitle: str(input.senderTitle),
  };
  return { ok: true as const, me, supabase, c, details, settings: readEmailSettings(setting.data.value) };
}

export async function previewAssessment(candidateId: string, input: AssessmentInput): Promise<{ ok: true; html: string; subject: string; problems: string[] } | Fail> {
  const l = await load(candidateId, input);
  if (!l.ok) return l;
  try {
    const name = await renderNameImage(l.details.fullName);
    const r = renderAssessment(emailTemplate("assessment"), l.details, l.settings, PREVIEW_ASSET_BASE, {
      preview: true,
      sentAt: new Date(),
      nameImage: { src: `data:image/png;base64,${name.png.toString("base64")}`, width: name.width, height: name.height },
    });
    return { ok: true, html: r.html, subject: r.subject, problems: assessmentProblems(l.details, l.settings) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function sendAssessment(args: { candidateId: string; input: AssessmentInput; mode: "test" | "real"; resend?: boolean; testTo?: string }): Promise<{ ok: true; message: string } | Fail> {
  const l = await load(args.candidateId, args.input);
  if (!l.ok) return l;
  const { me, supabase, c, details, settings } = l;
  const problems = assessmentProblems(details, settings);
  if (problems.length) return { ok: false, error: problems.join("; ") };

  const allowed = testAddresses(me.email);
  const testTo = args.testTo ? allowed.find((a) => a.toLowerCase() === args.testTo!.trim().toLowerCase()) : allowed[0];
  if (args.mode === "test" && !testTo) return { ok: false, error: "Tests can only go to your own email or the test addresses set up for the Mail page." };

  let mode: "test" | "real" | "resend" = args.mode === "test" ? "test" : "real";
  if (mode === "real") {
    const { data: prior, error } = await supabase.from("candidate_emails").select("id").eq("candidate_id", c.id).eq("kind", "assessment").neq("mode", "test").eq("status", "sent").limit(1);
    if (error) return { ok: false, error: `Couldn't check what was already sent: ${error.message}` };
    if (prior?.length) {
      if (!args.resend) return { ok: false, error: `${c.name} already got this email. Use Resend to send it again.` };
      mode = "resend";
    }
  }

  const appUrl = publicAppUrl();
  if (!appUrl) return { ok: false, error: "The name picture needs a public address: set PUBLIC_APP_URL (README → Mail setup)." };
  let rendered;
  let jdPdf;
  try {
    // The role's job description goes out unchanged: it names no candidate.
    jdPdf = await readFile(path.join(process.cwd(), "src", "lib", "mail", "assets", `jd-${details.role}.pdf`));
    const image = await renderNameImage(details.fullName);
    rendered = renderAssessment(emailTemplate("assessment"), details, settings, emailAssetBaseUrl(), {
      sentAt: new Date(),
      nameImage: { src: `${appUrl}/mail-name/${nameImageFile(details.fullName.replace(/\s+/g, " "))}`, width: image.width, height: image.height },
    });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }

  const to = mode === "test" ? testTo! : details.to;
  const subject = `${mode === "test" ? "[TEST] " : ""}${rendered.subject}`;
  const result = await sendViaAppsScript({
    to, subject, html: rendered.html, text: rendered.text,
    attachments: [{ name: `HTLB Systems - ${details.role} Job Description.pdf`, mimeType: "application/pdf", base64: jdPdf.toString("base64") }],
  }, "hr");
  const { error: logError } = await supabase.from("candidate_emails").insert({
    candidate_id: c.id,
    candidate_name: c.name,
    role: c.role,
    kind: "assessment",
    mode,
    to_address: to,
    subject,
    details: { ...details, deadline: rendered.deadline },
    status: result.ok ? "sent" : "failed",
    message_id: result.ok ? result.messageId : null,
    error: result.ok ? null : result.error.slice(0, 1000),
  });
  revalidatePath(`/mail/${c.id}/assessment`);

  if (!result.ok) return { ok: false, error: result.error };
  const left = result.remainingQuota !== null ? ` · ${result.remainingQuota} emails left today on the HR account` : "";
  const saved = logError ? ` (but it wasn't saved in the log: ${logError.message})` : "";
  return { ok: true, message: `${mode === "test" ? "Test sent" : "Sent"} to ${to}${left}${saved}` };
}
