import { describe, expect, it } from "vitest";
import { assessmentProblems, formatDeadline, jdToHtml, normaliseName, readEmailSettings, renderAssessment, type AssessmentDetails } from "./assessment";
import { emailTemplate } from "./layout";

const settings = readEmailSettings({ roles: { ZBM: { jd: "**Lead** the zone\n\n- Hire\n- Coach <b>" } } });
const details: AssessmentDetails = { to: "d@example.com", fullName: "Deepanshu Kumar", firstName: "", role: "ZBM", source: "Naukri", shortlistCode: "HTLB9531", senderName: "HR", senderTitle: "Senior HR" };
const opts = { sentAt: new Date("2026-12-11T12:00:00Z"), nameImage: { src: "https://example.com/n.png", width: 1280, height: 144 } };
const render = (d = details, s = settings) => renderAssessment(emailTemplate("assessment"), d, s, "https://x.test/email/", opts);

describe("assessment email", () => {
  it("renders as designed", async () => {
    const r = render();
    expect(r.html).not.toMatch(/\{\{[A-Z0-9_]+\}\}/);
    expect(r.subject).toBe("Shortlisted for Round 1 – ZBM Assessment | HTLB Systems");
    expect(r.html).toContain("HTLB9531");
    expect(r.html).toContain('href="https://htlbsystems.com/zbmassessment"');
    expect(r.html).toContain("banner-assessment.gif");
    expect(r.text).toContain("14 Dec 2026, 5:30 PM");
    await expect(r.html).toMatchFileSnapshot("./__snapshots__/assessment-email.html");
  });

  it("points to the attached PDF when there is no extra job description text", () => {
    expect(render(details, readEmailSettings({})).html).toContain("attached to this email as a PDF");
    expect(assessmentProblems({ ...details, to: "" }, settings)).toEqual(["The candidate has no email address"]);
  });

  it("escapes the job description and values", () => {
    expect(jdToHtml(settings.roles.ZBM.jd)).toContain("<b>Lead</b> the zone</p><ul");
    expect(jdToHtml(settings.roles.ZBM.jd)).toContain("Coach &lt;b&gt;</li></ul>");
    expect(render({ ...details, source: "<img> {{ROLE}}" }).html).toContain("&lt;img&gt; {{ROLE}}");
  });

  it("formats the deadline in India time and tidies names", () => {
    expect(formatDeadline(new Date("2026-12-31T20:00:00Z"), 72)).toBe("4 Jan 2027, 1:30 AM");
    expect(normaliseName("PRATYUSH  SHARMA")).toBe("Pratyush Sharma");
    expect(normaliseName("R K NAIR")).toBe("R K Nair");
    expect(normaliseName("Ian McDonald")).toBe("Ian McDonald");
  });
});
