/**
 * Round 1 – JD & Assessment email: its settings, validation and filling in the template.
 * Pure functions, safe in the browser too (Settings previews the job description with them).
 */
import { formatInTimeZone } from "date-fns-tz";
import type { Role } from "@/lib/candidates/types";
import { IST } from "@/lib/dates";
import { COMPANY_MAIL, ROLE_TITLES } from "./config";
import { escapeHtml, firstNameOf, imageTokens, isValidEmail, type NameImageRef } from "./welcome";

export interface RoleEmailSettings {
  title: string;
  jd: string; // plain text: "- " starts a bullet, **bold**, empty line = new paragraph
  testLink: string;
  code: string;
}

export interface EmailSettings {
  roles: Record<Role, RoleEmailSettings>;
  passScore: number;
  deadlineHours: number;
  defaultSource: string;
}

export const DEFAULT_EMAIL_SETTINGS: EmailSettings = {
  roles: {
    ZBM: { title: ROLE_TITLES.ZBM, jd: "", testLink: "https://htlbsystems.com/zbmassessment", code: "HTLB9531" },
    HOS: { title: ROLE_TITLES.HOS, jd: "", testLink: "https://htlbsystems.com/hosassessment", code: "HTLB7563" },
  },
  passScore: 80,
  deadlineHours: 72,
  defaultSource: "Naukri",
};

const obj = (v: unknown) => (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
const text = (v: unknown, d: string) => (typeof v === "string" ? v : d);
const positive = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : d);

/** Settings value → settings (anything missing falls back to the defaults). */
export function readEmailSettings(value: unknown): EmailSettings {
  const v = obj(value);
  const role = (key: Role): RoleEmailSettings => {
    const r = obj(obj(v.roles)[key]);
    const d = DEFAULT_EMAIL_SETTINGS.roles[key];
    return { title: text(r.title, d.title), jd: text(r.jd, d.jd), testLink: text(r.testLink, d.testLink), code: text(r.code, d.code) };
  };
  return {
    roles: { ZBM: role("ZBM"), HOS: role("HOS") },
    passScore: positive(v.passScore, DEFAULT_EMAIL_SETTINGS.passScore),
    deadlineHours: positive(v.deadlineHours, DEFAULT_EMAIL_SETTINGS.deadlineHours),
    defaultSource: text(v.defaultSource, DEFAULT_EMAIL_SETTINGS.defaultSource),
  };
}

const inline = (line: string) => escapeHtml(line).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");

/** The job description as email HTML. Everything typed is escaped first, so no HTML can get in. */
export function jdToHtml(jd: string): string {
  return jd
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((block) => {
      let html = "";
      let para: string[] = [];
      let items: string[] = [];
      const flush = () => {
        if (para.length) html += `<p style="margin:0 0 12px;">${para.join("<br>")}</p>`;
        if (items.length) html += `<ul style="margin:0 0 12px; padding-left:22px;">${items.map((i) => `<li style="margin:0 0 6px;">${i}</li>`).join("")}</ul>`;
        para = [];
        items = [];
      };
      for (const line of block.split("\n").map((l) => l.trim()).filter(Boolean)) {
        const bullet = /^[-•*]\s+(.*)$/.exec(line);
        if (bullet) {
          if (para.length) flush();
          items.push(inline(bullet[1]));
        } else {
          if (items.length) flush();
          para.push(inline(line));
        }
      }
      flush();
      return html;
    })
    .join("");
}

/** "PRATYUSH SHARMA" → "Pratyush Sharma". Mixed case is left as typed; short all-caps words stay (initials). */
export function normaliseName(name: string): string {
  const n = name.trim().replace(/\s+/g, " ");
  if (n !== n.toUpperCase() && n !== n.toLowerCase()) return n;
  return n
    .split(" ")
    .map((w) => (w.length <= 2 && w === w.toUpperCase() ? w : w.toLowerCase().replace(/(^|[.'-])\p{L}/gu, (m) => m.toUpperCase())))
    .join(" ");
}

/** Send time + the allowed hours, in India time: "14 Dec 2026, 5:30 PM". */
export function formatDeadline(sentAt: Date, hours: number): string {
  return formatInTimeZone(new Date(sentAt.getTime() + hours * 3_600_000), IST, "d MMM yyyy, h:mm a");
}

export interface AssessmentDetails {
  to: string;
  fullName: string;
  firstName: string;
  role: Role;
  source: string;
  shortlistCode: string;
  senderName: string;
  senderTitle: string;
}

const JD_ATTACHED = "The job description is attached to this email as a PDF.";

export function assessmentProblems(d: AssessmentDetails, s: EmailSettings): string[] {
  const r = s.roles[d.role];
  const problems: string[] = [];
  if (!d.to.trim()) problems.push("The candidate has no email address");
  else if (!isValidEmail(d.to)) problems.push(`Candidate email looks wrong: "${d.to.trim()}"`);
  if (!/^https:\/\/\S+$/.test(r.testLink.trim())) problems.push(`The ${d.role} assessment link must start with https://`);
  for (const [value, label] of [[d.fullName, "Full name"], [d.shortlistCode, "Shortlisting code"], [d.source, "Source"], [d.senderName, "Sender name"], [d.senderTitle, "Sender title"]]) {
    if (!value.trim()) problems.push(`${label} is empty`);
  }
  return problems;
}

export const assessmentSubject = (role: Role) => `Shortlisted for Round 1 – ${role} Assessment | HTLB Systems`;

/** With `preview`, an incomplete email is still drawn (missing values show as [labels]); otherwise it throws. */
export function renderAssessment(
  template: string,
  d: AssessmentDetails,
  s: EmailSettings,
  assetBaseUrl: string,
  opts: { sentAt: Date; nameImage: NameImageRef; preview?: boolean },
) {
  if (!opts.preview) {
    const problems = assessmentProblems(d, s);
    if (problems.length) throw new Error(problems.join("; "));
  }
  const r = s.roles[d.role];
  const values: Record<string, string> = {
    FULL_NAME: d.fullName.trim(),
    FIRST_NAME: firstNameOf(d),
    ROLE: r.title,
    SOURCE: d.source.trim(),
    SHORTLIST_CODE: d.shortlistCode.trim(),
    DEADLINE: formatDeadline(opts.sentAt, s.deadlineHours),
    PASS_SCORE: String(s.passScore),
    TEST_LINK: r.testLink.trim(),
    SENDER_NAME: d.senderName.trim(),
    SENDER_TITLE: d.senderTitle.trim(),
    ...COMPANY_MAIL,
  };
  const base = assetBaseUrl.replace(/\/?$/, "/");
  const map: Record<string, string> = {
    ...Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v ? escapeHtml(v) : `[${k}]`])),
    ...imageTokens(base),
    IMG_BANNER: `${base}banner-assessment.gif`,
    NAME_IMG: escapeHtml(opts.nameImage.src),
    NAME_IMG_HEIGHT: String(Math.round((opts.nameImage.height * 390) / opts.nameImage.width)),
    JD_HTML: jdToHtml(r.jd) || `<p style="margin:0 0 12px;">${JD_ATTACHED}</p>`,
  };
  // One pass, so "{{…}}" typed into a value is never filled in itself; unknown tokens are caught.
  const missing = new Set<string>();
  const html = template
    .replace(/<!--[\s\S]*?-->/g, (c) => (c.includes("Words in double curly braces") ? "" : c))
    .replace(/\{\{([A-Z0-9_]+)\}\}/g, (m, k: string) => (k in map ? map[k] : (missing.add(m), m)));
  if (missing.size) throw new Error(`Missing values for: ${[...missing].join(", ")}`);

  const plain =
    `Dear ${values.FIRST_NAME},\n\n` +
    `Thank you for applying for the position of ${values.ROLE} at HTLB Systems through ${values.SOURCE}. Your profile has been shortlisted for Round 1 – JD & Assessment.\n\n` +
    `Your shortlisting code: ${values.SHORTLIST_CODE}\n` +
    `Complete the assessment by: ${values.DEADLINE}\n` +
    `To qualify: above ${values.PASS_SCORE}%, in one attempt only.\n` +
    `Assessment link: ${values.TEST_LINK}\n\n` +
    `Job description: ${values.ROLE}\n${r.jd.replace(/\*\*/g, "").trim() || JD_ATTACHED}\n\n` +
    `Best of luck,\n${values.SENDER_NAME}\n${values.SENDER_TITLE}, HTLB Systems\n` +
    `${COMPANY_MAIL.COMPANY_PHONE} | ${COMPANY_MAIL.COMPANY_EMAIL} | https://htlbsystems.com`;

  return { subject: assessmentSubject(d.role), html, text: plain, deadline: values.DEADLINE };
}
