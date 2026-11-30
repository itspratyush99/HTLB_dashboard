/**
 * Welcome email: validation and filling in the HTML template.
 * Ported from Email/htlb-email-kit/reference/apps-script-Code.gs (same tokens, rules and plain-text version).
 * Pure functions (no database, no file system) so they can be unit-tested; the template HTML is passed in.
 */
import type { Role } from "@/lib/candidates/types";
import { COMPANY_MAIL, ROLE_TITLES } from "./config";

/** What the sender fills in (or confirms) for one candidate. Dates and times come from <input type="date|time">. */
export interface WelcomeDetails {
  to: string;
  cc: string;
  fullName: string;
  firstName: string; // empty → first word of the full name
  role: Role;
  department: string;
  joiningDate: string; // YYYY-MM-DD
  reportingTime: string; // HH:MM (24h)
  manager: string;
  employeeId: string;
  location: string;
  senderName: string;
  senderTitle: string;
}

export const WELCOME_FIELDS: { key: keyof WelcomeDetails; label: string; required: boolean }[] = [
  { key: "to", label: "Candidate email", required: true },
  { key: "cc", label: "CC", required: false },
  { key: "fullName", label: "Full name", required: true },
  { key: "firstName", label: "First name", required: false },
  { key: "role", label: "Role", required: true },
  { key: "department", label: "Department", required: true },
  { key: "joiningDate", label: "Joining date", required: true },
  { key: "reportingTime", label: "Reporting time", required: true },
  { key: "manager", label: "Reporting to (manager)", required: true },
  { key: "employeeId", label: "Employee ID", required: true },
  { key: "location", label: "Location", required: true },
  { key: "senderName", label: "Sender name", required: true },
  { key: "senderTitle", label: "Sender title", required: true },
];

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function isValidEmail(v: string): boolean {
  return EMAIL_RE.test(v.trim());
}

/** CC may hold several addresses separated by commas. */
export function splitAddresses(v: string): string[] {
  return v.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}

/** Every problem that would stop the email being sent (empty list = ready). */
export function welcomeProblems(d: Partial<WelcomeDetails>): string[] {
  const problems: string[] = [];
  for (const f of WELCOME_FIELDS) {
    if (f.required && !String(d[f.key] ?? "").trim()) problems.push(`${f.label} is empty`);
  }
  if (d.to?.trim() && !isValidEmail(d.to)) problems.push(`Candidate email looks wrong: "${d.to.trim()}"`);
  for (const cc of splitAddresses(d.cc ?? "")) if (!isValidEmail(cc)) problems.push(`CC address looks wrong: "${cc}"`);
  if (d.role && !(d.role in ROLE_TITLES)) problems.push(`Role must be one of: ${Object.keys(ROLE_TITLES).join(", ")}`);
  if (d.joiningDate?.trim() && !formatJoiningDate(d.joiningDate)) problems.push("Joining date is not a valid date");
  if (d.reportingTime?.trim() && !formatReportingTime(d.reportingTime)) problems.push("Reporting time is not a valid time");
  return problems;
}

/** "&", "<", ">", '"' and "'" made safe for HTML text and attribute values. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12-05" → "5 December 2026" (a calendar date, so no time-zone shift). Invalid → null. */
export function formatJoiningDate(ymd: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}

/** "10:00" → "10:00 AM", "14:30" → "2:30 PM". Invalid → null. */
export function formatReportingTime(hm: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${h % 12 === 0 ? 12 : h % 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

export function firstNameOf(d: Pick<WelcomeDetails, "firstName" | "fullName">): string {
  return d.firstName.trim() || d.fullName.trim().split(/\s+/)[0] || "";
}

export function welcomeSubject(d: Pick<WelcomeDetails, "firstName" | "fullName">): string {
  return `Welcome to HTLB Systems, ${firstNameOf(d)}!`;
}

/** The values for the text tokens (before escaping). */
function textValues(d: WelcomeDetails): Record<string, string> {
  return {
    FULL_NAME: d.fullName.trim(),
    FIRST_NAME: firstNameOf(d),
    ROLE: ROLE_TITLES[d.role] ?? "",
    DEPARTMENT: d.department.trim(),
    JOINING_DATE: formatJoiningDate(d.joiningDate) ?? "",
    REPORTING_TIME: formatReportingTime(d.reportingTime) ?? "",
    MANAGER: d.manager.trim(),
    EMPLOYEE_ID: d.employeeId.trim(),
    LOCATION: d.location.trim(),
    SENDER_NAME: d.senderName.trim(),
    SENDER_TITLE: d.senderTitle.trim(),
    ...COMPANY_MAIL,
  };
}

/** Image and style tokens, built from configuration (never from user input). */
export function imageTokens(assetBaseUrl: string): Record<string, string> {
  const base = assetBaseUrl.replace(/\/?$/, "/");
  return {
    IMG_BANNER: `${base}htlb-banner.gif`,
    IMG_LINE: `${base}htlb-line.png`,
    IMG_FOOTER: `${base}htlb-footer.png`,
    STRIP_BG_ATTR: `background="${base}htlb-strip.png" `,
    STRIP_BG_STYLE: `background-image:url('${base}htlb-strip.png'); `,
    WM_ATTR: `background="${base}htlb-watermark.png" `,
    WM_STYLE: `background-image:url('${base}htlb-watermark.png'); background-repeat:no-repeat; background-position:center center; background-size:80% auto; `,
  };
}

const PLACEHOLDER_LABELS: Record<string, string> = Object.fromEntries(
  [
    ["DEPARTMENT", "Department"],
    ["JOINING_DATE", "Joining date"],
    ["REPORTING_TIME", "Reporting time"],
    ["MANAGER", "Manager"],
    ["EMPLOYEE_ID", "Employee ID"],
    ["LOCATION", "Location"],
    ["FULL_NAME", "Full name"],
    ["FIRST_NAME", "First name"],
    ["SENDER_NAME", "Sender name"],
    ["SENDER_TITLE", "Sender title"],
    ["ROLE", "Role"],
  ],
);

function fill(html: string, map: Record<string, string>): string {
  for (const [k, v] of Object.entries(map)) html = html.split(`{{${k}}}`).join(v);
  return html;
}

export interface RenderedWelcome {
  subject: string;
  html: string;
  text: string;
}

/** The name picture for the strip under the banner (see name-image.tsx): its address and size at 1280px wide. */
export interface NameImageRef {
  src: string;
  width: number;
  height: number;
}

/**
 * Fills the template. With `preview`, empty values show as [Label] so the sender can see what is missing;
 * otherwise the details must be complete and any token left unfilled throws (never send a half-filled email).
 */
export function renderWelcome(template: string, d: WelcomeDetails, assetBaseUrl: string, opts: { preview?: boolean; nameImage: NameImageRef }): RenderedWelcome {
  if (!opts.preview) {
    const problems = welcomeProblems(d);
    if (problems.length) throw new Error(problems.join("; "));
  }
  const values = textValues(d);
  const escaped: Record<string, string> = {};
  for (const [k, v] of Object.entries(values)) {
    escaped[k] = v ? escapeHtml(v) : opts.preview ? `[${PLACEHOLDER_LABELS[k] ?? k}]` : "";
  }
  const name = {
    NAME_IMG: escapeHtml(opts.nameImage.src),
    // The email shows it 390px wide (Gmail iPhone sizing), so the height attribute is scaled to match.
    NAME_IMG_HEIGHT: String(Math.round((opts.nameImage.height * 390) / opts.nameImage.width)),
  };
  const html = fill(fill(fill(template, escaped), imageTokens(assetBaseUrl)), name);
  const leftover = html.match(/\{\{[A-Z0-9_]+\}\}/g);
  if (leftover) throw new Error(`Missing values for: ${[...new Set(leftover)].join(", ")}`);

  const v = values;
  const text =
    `Dear ${v.FIRST_NAME},\n\n` +
    `Congratulations! On behalf of everyone at HTLB Systems, we are pleased to welcome you as our new ${v.ROLE} in the ${v.DEPARTMENT} team.\n\n` +
    `Joining date: ${v.JOINING_DATE}\nReporting time: ${v.REPORTING_TIME}\nReporting to: ${v.MANAGER}\nLocation: ${v.LOCATION}\n\n` +
    `Warm regards,\n${v.SENDER_NAME}\n${v.SENDER_TITLE}, HTLB Systems\n` +
    `${COMPANY_MAIL.COMPANY_PHONE} | ${COMPANY_MAIL.COMPANY_EMAIL} | https://htlbsystems.com`;

  return { subject: welcomeSubject(d), html, text };
}
