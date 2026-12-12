/**
 * Talks to the Google Apps Script web app that actually sends the email (free, from the Google account
 * that deployed it). Server only: the URL and the shared secret never reach the browser.
 * The script itself is apps-script/Mailer.gs; setup steps are in README → Mail setup.
 */
import "server-only";

export interface MailAttachment {
  name: string;
  mimeType: string;
  base64: string;
}

export interface MailRequest {
  to: string;
  cc?: string;
  subject: string;
  html: string;
  text: string;
  attachments?: MailAttachment[];
}

export type MailerResult = { ok: true; messageId: string | null; remainingQuota: number | null } | { ok: false; error: string };

export interface MailerStatus {
  ok: boolean;
  account?: string;
  remainingQuota?: number;
  aliases?: string[];
  error?: string;
}

/** Which Google account sends: the usual one (welcome emails) or HR (assessment emails). Each has its own script. */
export type MailAccount = "default" | "hr";

function config(account: MailAccount): { url: string; secret: string } | null {
  const hr = account === "hr";
  const url = (hr ? process.env.MAIL_HR_APPS_SCRIPT_URL : process.env.MAIL_APPS_SCRIPT_URL)?.trim();
  const secret = (hr ? process.env.MAIL_HR_APPS_SCRIPT_SECRET : process.env.MAIL_APPS_SCRIPT_SECRET)?.trim();
  return url && secret ? { url, secret } : null;
}

export const NOT_SET_UP =
  "Sending isn't set up yet: add MAIL_APPS_SCRIPT_URL and MAIL_APPS_SCRIPT_SECRET in Vercel (README → Mail setup), then redeploy.";

export function mailerConfigured(account: MailAccount = "default"): boolean {
  return config(account) !== null;
}

export const HR_NOT_SET_UP =
  "The HR sending account isn't set up yet: add MAIL_HR_APPS_SCRIPT_URL and MAIL_HR_APPS_SCRIPT_SECRET (README → Mail setup), then redeploy.";

/** Preview deployments never send unless EMAIL_DRY_RUN=false; elsewhere EMAIL_DRY_RUN=true switches sending off. */
function dryRun(): boolean {
  const v = process.env.EMAIL_DRY_RUN?.trim().toLowerCase();
  return v === "true" || (process.env.VERCEL_ENV === "preview" && v !== "false");
}

async function post(body: Record<string, unknown>, timeoutMs: number, account: MailAccount): Promise<Record<string, unknown>> {
  const cfg = config(account);
  if (!cfg) throw new Error(account === "hr" ? HR_NOT_SET_UP : NOT_SET_UP);
  let res: Response;
  try {
    // Apps Script answers a POST with a redirect to the result; fetch follows it.
    res = await fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // text/plain avoids a CORS preflight on Google's side
      body: JSON.stringify({ ...body, secret: cfg.secret }),
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    throw new Error(timedOut ? "The mail service took too long to answer. Check the email log before trying again." : "Couldn't reach the mail service (Apps Script).");
  }
  const text = await res.text();
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Error(
      res.status >= 400
        ? `The mail service answered with an error (HTTP ${res.status}).`
        : "The mail service didn't answer as expected. Check the Apps Script deployment: Execute as \"Me\", Who has access \"Anyone\", and that MAIL_APPS_SCRIPT_URL ends in /exec.",
    );
  }
}

export async function sendViaAppsScript(req: MailRequest, account: MailAccount = "default"): Promise<MailerResult> {
  // Reported as a failure so a dry run is never logged as sent.
  if (dryRun()) return { ok: false, error: "Dry run: nothing was sent." };
  const hr = account === "hr";
  try {
    const r = await post(
      {
        action: "send",
        to: req.to,
        cc: req.cc || "",
        subject: req.subject,
        html: req.html,
        text: req.text,
        fromName: process.env.MAIL_FROM_NAME?.trim() || "HTLB Systems",
        from: hr ? "" : process.env.MAIL_FROM_ADDRESS?.trim() || "",
        replyTo: hr ? "hr@htlbsystems.com" : process.env.MAIL_REPLY_TO?.trim() || "recruitments@htlbsystems.com",
        attachments: req.attachments ?? [],
      },
      45_000,
      account,
    );
    if (r.ok === true) {
      return { ok: true, messageId: typeof r.messageId === "string" ? r.messageId : null, remainingQuota: typeof r.remainingQuota === "number" ? r.remainingQuota : null };
    }
    return { ok: false, error: typeof r.error === "string" ? r.error : "The mail service refused the email." };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function mailerStatus(): Promise<MailerStatus> {
  if (!config("default")) return { ok: false, error: NOT_SET_UP };
  try {
    const r = await post({ action: "ping" }, 15_000, "default");
    if (r.ok !== true) return { ok: false, error: typeof r.error === "string" ? r.error : "The mail service refused the check." };
    return {
      ok: true,
      account: typeof r.account === "string" ? r.account : undefined,
      remainingQuota: typeof r.remainingQuota === "number" ? r.remainingQuota : undefined,
      aliases: Array.isArray(r.aliases) ? (r.aliases as string[]) : undefined,
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
