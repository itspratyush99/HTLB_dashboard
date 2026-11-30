import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { escapeHtml, formatJoiningDate, formatReportingTime, renderWelcome, welcomeProblems, type WelcomeDetails } from "./welcome";

const template = readFileSync(path.join(process.cwd(), "src/lib/mail/templates/welcome-email.html"), "utf8");
const BASE = "https://htlbsystems.com/email/";
const NAME = { src: "https://lh3.googleusercontent.com/d/abc", width: 1280, height: 144 };
const render = (d: WelcomeDetails, preview = false) => renderWelcome(template, d, BASE, { preview, nameImage: NAME });

const details: WelcomeDetails = {
  to: "vaarun@example.com",
  cc: "",
  fullName: "Vaarun Gandhi",
  firstName: "",
  role: "HOS",
  department: "Sales & Business Development",
  joiningDate: "2026-12-05",
  reportingTime: "10:00",
  manager: "Pratyush",
  employeeId: "HTLB-0616",
  location: "Gurugram",
  senderName: "Umer Rehman",
  senderTitle: "Senior HR",
};

describe("welcome email", () => {
  it("fills every token and leaves none behind", () => {
    const r = render(details);
    expect(r.html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(r.html).toContain("Dear Vaarun,");
    expect(r.html).toContain("Head of State (HOS)");
    expect(r.html).toContain("Sales &amp; Business Development");
    expect(r.html).toContain("5 December 2026");
    expect(r.html).toContain("10:00 AM");
    expect(r.html).toContain(`src="${BASE}htlb-banner.gif"`);
    expect(r.html).toContain(`background="${BASE}htlb-watermark.png" style="background-image:url('${BASE}htlb-watermark.png');`);
    expect(r.subject).toBe("Welcome to HTLB Systems, Vaarun!");
    expect(r.text).toContain("Joining date: 5 December 2026");
    expect(r.text).toContain("Head of State (HOS)");
  });

  it("shows the name as a picture (dark mode can't recolour it), with the name as alt text", () => {
    const r = render(details);
    expect(r.html).toContain(`src="${NAME.src}" width="390" height="44" alt="Vaarun Gandhi."`);
    expect(r.html).not.toContain("gmail-blend-screen\"><div");
  });

  it("keeps the template's Gmail fixes", () => {
    const r = render(details);
    expect(r.html).toContain('class="gmail-fix"');
    expect(r.html).toContain('width="390"');
    expect(r.html).toContain('<meta name="color-scheme" content="light only">');
  });

  it("maps ZBM to its title", () => {
    expect(render({ ...details, role: "ZBM" }).html).toContain("Zonal Business Manager (ZBM)");
  });

  it("escapes HTML in names", () => {
    const r = render({ ...details, fullName: `<script>alert("x")</script> O'Neil` });
    expect(r.html).not.toContain("<script>alert");
    expect(r.html).toContain('alt="&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; O&#39;Neil."');
    expect(escapeHtml(`&<>"'`)).toBe("&amp;&lt;&gt;&quot;&#39;");
  });

  it("refuses unknown roles and incomplete details", () => {
    expect(() => render({ ...details, role: "CEO" as never })).toThrow(/Role must be one of/);
    expect(() => render({ ...details, department: " " })).toThrow(/Department is empty/);
    expect(welcomeProblems({ ...details, to: "not-an-email" })).toEqual(['Candidate email looks wrong: "not-an-email"']);
    expect(welcomeProblems({ ...details, cc: "a@b.co, nope" })).toEqual(['CC address looks wrong: "nope"']);
  });

  it("shows [labels] for missing values in preview mode", () => {
    const r = render({ ...details, department: "", employeeId: "" }, true);
    expect(r.html).toContain("[Department]");
    expect(r.html).toContain("[Employee ID]");
  });

  it("formats dates and times", () => {
    expect(formatJoiningDate("2026-12-05")).toBe("5 December 2026");
    expect(formatJoiningDate("2026-02-30")).toBeNull();
    expect(formatReportingTime("00:15")).toBe("12:15 AM");
    expect(formatReportingTime("12:00")).toBe("12:00 PM");
    expect(formatReportingTime("14:30")).toBe("2:30 PM");
    expect(formatReportingTime("25:00")).toBeNull();
  });
});
