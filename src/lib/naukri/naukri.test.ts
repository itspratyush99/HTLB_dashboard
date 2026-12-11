import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { describe, expect, it } from "vitest";
import {
  cleanText,
  parseAnswer,
  parseDate,
  parseEmails,
  parseExperienceMonths,
  parsePhones,
  parseSalaryLakhs,
  safeUrl,
} from "./clean";
import { classifyRows, type DedupeKey, type ExistingCandidate } from "./dedupe";
import { parseNaukriRows } from "./parse";
import { readSheet } from "./read";
import { DEFAULT_ROLE_KEYWORDS, detectRole } from "./roles";

describe("cleaning rules", () => {
  it("treats NA-style placeholders as empty", () => {
    expect(cleanText(" NA ")).toBeNull();
    expect(cleanText("n/a")).toBeNull();
    expect(cleanText("  ICICI   Bank ")).toBe("ICICI Bank");
  });

  it("reads Naukri dates and other common formats", () => {
    expect(parseDate("09-Nov-2026")).toBe("2026-11-09");
    expect(parseDate("25 Oct 2026")).toBe("2026-10-25");
    expect(parseDate("05/02/1999")).toBe("1999-02-05"); // day first
    expect(parseDate("2026-11-09")).toBe("2026-11-09");
    expect(parseDate(46335)).toBe("2026-11-09"); // Excel date serial
    expect(parseDate("NA")).toBeNull();
    expect(parseDate("31-Feb-2026")).toBeUndefined();
    expect(parseDate("someday")).toBeUndefined();
  });

  it("splits phone numbers and finds the first valid Indian mobile", () => {
    expect(parsePhones("8454089323, +400604")).toMatchObject({ primary: "8454089323", alternate: "+400604" });
    expect(parsePhones("919962791460")).toMatchObject({ primary: "9962791460", alternate: null });
    expect(parsePhones("+91 99627 91460")).toMatchObject({ primary: "9962791460" });
    expect(parsePhones("09962791460")).toMatchObject({ primary: "9962791460" });
    expect(parsePhones("12345, 9962791460")).toMatchObject({ primary: "9962791460", alternate: "12345" });
    expect(parsePhones(9876543210)).toMatchObject({ primary: "9876543210" }); // stored as a number
    expect(parsePhones("9.876543210E+09")).toMatchObject({ primary: "9876543210", damaged: false });
    expect(parsePhones("9.87E+09")).toMatchObject({ primary: null, damaged: true }); // digits lost
    expect(parsePhones("NA")).toMatchObject({ primary: null, raw: null });
  });

  it("converts experience to months", () => {
    expect(parseExperienceMonths("3 Year(s) 6 Month(s)")).toBe(42);
    expect(parseExperienceMonths("10 Year(s) 0 Month(s)")).toBe(120);
    expect(parseExperienceMonths("Fresher")).toBe(0);
    expect(parseExperienceMonths("NA")).toBeNull();
  });

  it("converts salary to INR lakhs, ignoring a wrong currency label", () => {
    expect(parseSalaryLakhs("Rs 15.90 Lakhs")).toBe(15.9);
    expect(parseSalaryLakhs("Rs 15 Lakhs")).toBe(15);
    expect(parseSalaryLakhs("USD 9.5 Lakhs")).toBe(9.5);
    expect(parseSalaryLakhs("Rs 1.2 Crore")).toBe(120);
    expect(parseSalaryLakhs("1500000")).toBe(15);
    expect(parseSalaryLakhs("NA")).toBeNull();
  });

  it("keeps answer text and extracts the leading number", () => {
    expect(parseAnswer("9.5 years")).toEqual({ t: "9.5 years", n: 9.5 });
    expect(parseAnswer("Yes")).toEqual({ t: "Yes", n: null });
    expect(parseAnswer("2 ")).toEqual({ t: "2", n: 2 });
    expect(parseAnswer("")).toEqual({ t: null, n: null });
  });

  it("splits a cell with two emails into main + alternate", () => {
    expect(parseEmails("a@x.com, b@y.com")).toEqual({ primary: "a@x.com", alternate: "b@y.com", invalid: null });
    expect(parseEmails("A@x.com, a@X.com")).toEqual({ primary: "A@x.com", alternate: null, invalid: null });
    expect(parseEmails("not-an-email")).toEqual({ primary: null, alternate: null, invalid: "not-an-email" });
    expect(parseEmails("NA")).toEqual({ primary: null, alternate: null, invalid: null });
  });

  it("only keeps web links", () => {
    expect(safeUrl("https://hiring.naukri.com/x")).toBe("https://hiring.naukri.com/x");
    expect(safeUrl("javascript:alert(1)")).toBeNull();
  });
});

describe("role detection", () => {
  const rules = DEFAULT_ROLE_KEYWORDS;
  it("matches phrases anywhere, ignoring case", () => {
    expect(detectRole("Zonal Business Manager (CTC 24 lac p.a)", rules).role).toBe("ZBM");
    expect(detectRole("HEAD OF STATES - Sales", rules).role).toBe("HOS");
  });
  it("matches ZBM / HOS only as whole words", () => {
    expect(detectRole("HOS - Mumbai", rules).role).toBe("HOS");
    expect(detectRole("ZBM(Gujarat)", rules).role).toBe("ZBM");
    expect(detectRole("Hospital Sales Manager", rules)).toEqual({ role: null, problem: "none" });
  });
  it("flags titles that match both roles", () => {
    expect(detectRole("ZBM / HOS combined opening", rules)).toEqual({ role: null, problem: "ambiguous" });
  });
});

describe("duplicate rules", () => {
  const existing: ExistingCandidate[] = [
    { id: "a", role: "ZBM", name: "Ravi Kumar", name_norm: "ravi kumar", email_norm: "ravi@x.com", primary_phone: "9876543210", stage_name: "FAQ Invited", created_at: "" },
  ];
  const key = (o: Partial<DedupeKey>): DedupeKey => ({
    role: "ZBM", name: "Ravi Kumar", name_norm: "ravi kumar", email_norm: "ravi@x.com", primary_phone: "9876543210", rowNumber: 2, ...o,
  });

  it("skips exact duplicates (name + phone + email)", () => {
    expect(classifyRows([key({})], existing)[0].kind).toBe("exact");
  });
  it("flags phone-or-email matches as possible duplicates", () => {
    expect(classifyRows([key({ name_norm: "ravi k" })], existing)[0].kind).toBe("possible");
    expect(classifyRows([key({ primary_phone: "9000000000" })], existing)[0].kind).toBe("possible");
  });
  it("completes people added from a test file (same role + mobile) instead of flagging them", () => {
    const tf: ExistingCandidate = { id: "t", role: "ZBM", name: "Sharad Gupta", name_norm: "sharad gupta", email_norm: null, primary_phone: "8218654588", stage_name: "JD Cleared", created_at: "", origin: "test_file" };
    const rows = [key({ name_norm: "sharad kumar gupta", email_norm: "s@x.com", primary_phone: "8218654588" }), key({ name_norm: "sharad kumar gupta", email_norm: "s@x.com", primary_phone: "8218654588", rowNumber: 3 })];
    const out = classifyRows(rows, [tf]);
    expect(out[0]).toEqual({ kind: "complete", candidate: tf });
    expect(out[1].kind).toBe("exact"); // listed twice: completed once, the repeat is skipped
    expect(classifyRows([key({ role: "HOS", primary_phone: "8218654588" })], [tf])[0].kind).toBe("new"); // other role
  });
  it("checks each role separately", () => {
    expect(classifyRows([key({ role: "HOS" })], existing)[0].kind).toBe("new");
  });
  it("catches the same person listed twice in one file", () => {
    const rows = [key({ email_norm: "new@x.com", primary_phone: "9111111111" }), key({ email_norm: "new@x.com", primary_phone: "9111111111", rowNumber: 3 })];
    expect(classifyRows(rows, []).map((c) => c.kind)).toEqual(["new", "exact"]);
  });
});

describe("CSV input", () => {
  it("handles a UTF-8 BOM, phone numbers in scientific notation and blank rows", () => {
    const csv = "﻿Job Title,Name,Email ID,Phone Number,Date of application\n" +
      "Head of States,Asha Rao,asha@x.com,9.876543210E+09,09-Nov-2026\n" +
      ",,,,\n" +
      "Something else,No Contact,NA,12345,09-Nov-2026\n";
    const bytes = new TextEncoder().encode(csv);
    const result = parseNaukriRows(readSheet(bytes.buffer as ArrayBuffer, "x.csv"), DEFAULT_ROLE_KEYWORDS);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].candidate).toMatchObject({ role: "HOS", primary_phone: "9876543210", applied_on: "2026-11-09" });
    expect(result.emptyRowsSkipped).toBe(1);
    expect(result.errors).toEqual([{ rowNumber: 4, name: "No Contact", message: "No valid mobile number and no email" }]);
  });

  it("rejects a file that is not a Naukri export", () => {
    const bytes = new TextEncoder().encode("Foo,Bar\n1,2\n");
    expect(parseNaukriRows(readSheet(bytes.buffer as ArrayBuffer, "x.csv"), DEFAULT_ROLE_KEYWORDS).missingColumns).toContain("name");
  });
});

// Runs only when your real sample is present (samples/ is not committed to git).
const SAMPLE = path.resolve(__dirname, "../../../samples/naukri_sample.xlsx");
describe.runIf(existsSync(SAMPLE))("real Naukri sample", () => {
  // Read lazily: the describe body runs even when the sample is missing (and the tests are skipped).
  const load = () => {
    const buf = readFileSync(SAMPLE);
    return parseNaukriRows(
      readSheet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, "naukri_sample.xlsx"),
      DEFAULT_ROLE_KEYWORDS,
    );
  };
  let cached: ReturnType<typeof load> | null = null;
  const result = new Proxy({} as ReturnType<typeof load>, { get: (_t, key) => (cached ??= load())[key as keyof ReturnType<typeof load>] });

  it("reads all 62 candidates as ZBM with no errors or warnings", () => {
    expect(result.rows.flatMap((r) => r.warnings)).toEqual([]);
    expect(result.missingColumns).toEqual([]);
    expect(result.unknownColumns).toEqual([]);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(62);
    expect(result.rows.every((r) => r.candidate.role === "ZBM")).toBe(true);
  });

  it("extracts every profile link, phone, date, salary and experience", () => {
    const c = result.rows.map((r) => r.candidate);
    expect(c.every((x) => x.profile_url?.startsWith("https://hiring.naukri.com/"))).toBe(true);
    expect(c.every((x) => /^[6-9]\d{9}$/.test(x.primary_phone ?? ""))).toBe(true);
    expect(c.filter((x) => x.alternate_phone).length).toBe(11);
    expect(c.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.applied_on ?? ""))).toBe(true);
    expect(c.filter((x) => x.salary_lakhs === null).length).toBe(1); // the one "NA"
    expect(c.every((x) => x.total_exp_months !== null)).toBe(true);
    expect(c.filter((x) => x.current_company === null).length).toBe(13); // "NA" → empty
    expect(c.filter((x) => x.dob === null).length).toBe(1);
    // 9 cells hold two emails; 5 of them repeat the same address, so 4 real alternates.
    expect(c.filter((x) => x.alternate_email).length).toBe(4);
    expect(c.every((x) => x.email && !x.email.includes(","))).toBe(true);
  });

  it("finds the 4 screening questions and which are numeric", () => {
    expect(result.questions.map((q) => q.question)).toEqual([
      "How many years of experience do you have in Sales?",
      "How many years of experience do you have in Stock Broking?",
      "How many years of experience do you have in Stock Market?",
      "What is your current CTC in Lacs per annum?",
    ]);
    expect(result.questions.every((q) => q.is_numeric)).toBe(true);
  });

  it("keeps the full original row", () => {
    expect(Object.keys(result.rows[0].candidate.raw)).toHaveLength(37); // 36 columns + profile link
  });

  it("re-uploading the same file gives only exact duplicates", () => {
    const keys = result.rows.map((r) => ({ ...r.candidate, role: r.candidate.role!, rowNumber: r.rowNumber }));
    const asExisting = keys.map((k, i) => ({ ...k, id: String(i), stage_name: "Shortlisted", created_at: "" }));
    expect(classifyRows(keys, asExisting).every((c) => c.kind === "exact")).toBe(true);
  });
});

// Keep the XLSX import used so the test file also confirms the library loads in Node.
it("SheetJS loads", () => expect(typeof XLSX.read).toBe("function"));

// ---------------------------------------------------------------- plan (preview decisions → import request)
import { buildPlan, toImportRequest } from "./plan";

describe("upload plan", () => {
  const csv =
    "Job Title,Name,Email ID,Phone Number\n" +
    "Zonal Business Manager (CTC 24 lac p.a),Ravi Kumar,ravi@x.com,9876543210\n" + // exact dup of saved candidate
    "Zonal Business Manager,Ravi K,ravi2@x.com,9876543210\n" + // possible dup (same phone)
    "Head of States,Asha Rao,asha@x.com,9123456789\n" + // new HOS
    "Regional Sales Lead,Meera Shah,meera@x.com,9988776655\n"; // unassigned
  const bytes = new TextEncoder().encode(csv);
  const parse = parseNaukriRows(readSheet(bytes.buffer as ArrayBuffer, "x.csv"), DEFAULT_ROLE_KEYWORDS);
  const existing: ExistingCandidate[] = [
    { id: "a", role: "ZBM", name: "Ravi Kumar", name_norm: "ravi kumar", email_norm: "ravi@x.com", primary_phone: "9876543210", stage_name: "FAQ Invited", created_at: "2026-11-01T00:00:00Z" },
  ];

  it("defaults: possible duplicates and unassigned rows are skipped", () => {
    const plan = buildPlan(parse, existing, {}, {});
    expect(plan.exactRows).toHaveLength(1);
    expect(plan.possibleRows).toHaveLength(1);
    expect(plan.unassignedRows).toHaveLength(1);
    expect(plan.toImport.map((r) => r.parsed.candidate.name)).toEqual(["Asha Rao"]);
  });

  it("applies the user's choices", () => {
    const plan = buildPlan(parse, existing, { 5: "ZBM" }, { 3: "add" });
    expect(plan.toImport.map((r) => `${r.role}:${r.parsed.candidate.name}`)).toEqual(["ZBM:Ravi K", "HOS:Asha Rao", "ZBM:Meera Shah"]);
    const req = toImportRequest(plan, parse, { name: "x.csv", size: 1 }, { 3: "add" });
    expect(req.counts).toMatchObject({ total_rows: 4, zbm_rows: 3, hos_rows: 1, duplicates_skipped: 1, flagged_count: 1, flagged_added: 1, flagged_skipped: 0, unassigned_count: 1 });
    expect(req.flagged[0].matched[0]).toMatchObject({ id: "a", stage: "FAQ Invited" });
    expect(req.unassigned).toEqual([{ row: 5, name: "Meera Shah", job_title: "Regional Sales Lead", decision: "ZBM" }]);
  });
});

import { DEFAULT_SHORTLIST_RULES } from "./shortlist";

// These rows were written for HOS ≥ 24 with a 12–24 band (Marigold). The band is off in the app now,
// but the code path stays, so the tests switch it on explicitly.
const BAND_RULES = { ...DEFAULT_SHORTLIST_RULES, minLakhs: { HOS: 24, ZBM: 5 }, reviewMinLakhs: { HOS: 12, ZBM: null } };

describe("upload plan with shortlisting", () => {
  const csv =
    "Job Title,Name,Email ID,Phone Number,Current Location,Total Experience,Annual Salary\n" +
    "Head of States,Hos Good,h1@x.com,9000000001,Mumbai,12 Year(s) 0 Month(s),Rs 30 Lakhs\n" +
    "Head of States,Hos Low,h2@x.com,9000000002,Pune,12 Year(s) 0 Month(s),Rs 18 Lakhs\n" +
    "Head of States,Hos Ncr,h3@x.com,9000000003,Gurgaon/Gurugram,15 Year(s) 0 Month(s),Rs 40 Lakhs\n" +
    "Zonal Business Manager,Zbm Good,z1@x.com,9000000004,Indore,3 Year(s) 2 Month(s),Rs 5.5 Lakhs\n" +
    "Zonal Business Manager,Zbm Fresher,z2@x.com,9000000005,Jaipur,Fresher,Rs 5 Lakhs\n" +
    "Zonal Business Manager,Zbm Noida Low,z3@x.com,9000000006,Noida,2 Year(s) 0 Month(s),Rs 3 Lakhs\n" +
    "Zonal Business Manager,Zbm Dup But Low,dup@x.com,9876543210,Surat,2 Year(s) 0 Month(s),Rs 2 Lakhs\n" +
    "Head of States,Hos Band Ncr,h4@x.com,9000000008,Noida,14 Year(s) 0 Month(s),Rs 20 Lakhs\n" +
    "Head of States,Hos Under Band,h5@x.com,9000000009,Lucknow,9 Year(s) 0 Month(s),Rs 10 Lakhs\n" +
    "Head of States,Hos Band Top,h6@x.com,9000000010,Bhopal,16 Year(s) 0 Month(s),Rs 23.5 Lakhs\n";
  const parse = parseNaukriRows(readSheet(new TextEncoder().encode(csv).buffer as ArrayBuffer, "x.csv"), DEFAULT_ROLE_KEYWORDS);
  const existing: ExistingCandidate[] = [
    { id: "a", role: "ZBM", name: "Zbm Dup But Low", name_norm: "zbm dup but low", email_norm: "dup@x.com", primary_phone: "9876543210", stage_name: "Shortlisted", created_at: "2026-11-01T00:00:00Z" },
  ];

  it("imports only shortlisted people and lists the rest with reasons", () => {
    const plan = buildPlan(parse, existing, {}, {}, BAND_RULES);
    expect(plan.toImport.map((r) => r.parsed.candidate.name)).toEqual(["Hos Good", "Zbm Good"]);
    expect(plan.notShortlistedRows.map((r) => [r.parsed.candidate.name, r.notShortlisted])).toEqual([
      ["Hos Ncr", ["Delhi NCR (Gurugram)"]],
      ["Zbm Fresher", ["Fresher"]],
      ["Zbm Noida Low", ["Salary 3 LPA (below 5 LPA)", "Delhi NCR (Noida)"]],
      ["Zbm Dup But Low", ["Salary 2 LPA (below 5 LPA)"]],
      ["Hos Band Ncr", ["Salary 20 LPA (below 24 LPA)", "Delhi NCR (Noida)"]], // NCR is never in the band
      ["Hos Under Band", ["Salary 10 LPA (below 24 LPA)"]],
    ]);
    // HOS 12–24 LPA, not NCR, not freshers: listed apart, not imported until picked.
    expect(plan.reviewRows.map((r) => r.parsed.candidate.name)).toEqual(["Hos Low", "Hos Band Top"]);
    expect(plan.exactRows).toHaveLength(0); // not-shortlisted rows aren't duplicate-checked
    expect(plan.counts).toMatchObject({ notShortlisted: 6, notShortlistedZbm: 3, notShortlistedHos: 3, review: 2, reviewPicked: 0 });
    const req = toImportRequest(plan, parse, { name: "x.csv", size: 1 }, {}, "rules");
    expect(req.candidates).toHaveLength(2);
    // Upload History keeps everyone not imported, the unpicked band rows included.
    expect(req.shortlist.notShortlisted).toHaveLength(8);
    expect(req.shortlist.notShortlisted[0]).toMatchObject({ row: 3, name: "Hos Low", role: "HOS", location: "Pune", salary_lakhs: 18, reasons: ["Salary 18 LPA (below 24 LPA)", "In the review band, not picked"] });
    expect(req.shortlist.picked).toEqual([]);
  });
  it("review-band people picked by hand are imported with the rest", () => {
    const hosLow = parse.rows.find((r) => r.candidate.name === "Hos Low")!.rowNumber;
    const plan = buildPlan(parse, existing, {}, {}, BAND_RULES, { [hosLow]: true });
    expect(plan.toImport.map((r) => r.parsed.candidate.name)).toEqual(["Hos Good", "Hos Low", "Zbm Good"]);
    expect(plan.counts).toMatchObject({ review: 2, reviewPicked: 1, importHos: 2 });
    const req = toImportRequest(plan, parse, { name: "x.csv", size: 1 }, {}, "rules");
    expect(req.shortlist.picked).toEqual([{ row: hosLow, name: "Hos Low", role: "HOS", salary_lakhs: 18 }]);
    expect(req.shortlist.notShortlisted.map((r) => r.name)).not.toContain("Hos Low");
    // Picks for rows outside the band do nothing.
    const ncr = parse.rows.find((r) => r.candidate.name === "Hos Ncr")!.rowNumber;
    expect(buildPlan(parse, existing, {}, {}, BAND_RULES, { [ncr]: true }).toImport).toHaveLength(2);
  });
  it("the band can be switched off in Settings", () => {
    const plan = buildPlan(parse, existing, {}, {}, { ...BAND_RULES, reviewMinLakhs: { HOS: null, ZBM: null } });
    expect(plan.reviewRows).toHaveLength(0);
    expect(plan.counts.notShortlisted).toBe(8);
    // The app's defaults now: HOS ≥ 20, no band. Hos Low (18) and Hos Band Top (23.5): 18 out, 23.5 in.
    const now = buildPlan(parse, existing, {}, {}, DEFAULT_SHORTLIST_RULES);
    expect(now.reviewRows).toHaveLength(0);
    expect(now.toImport.map((r) => r.parsed.candidate.name)).toEqual(["Hos Good", "Zbm Good", "Hos Band Top"]);
  });
  it("without rules everyone goes through, as before", () => {
    const plan = buildPlan(parse, existing, {}, {});
    expect(plan.notShortlistedRows).toHaveLength(0);
    expect(plan.toImport).toHaveLength(9);
    expect(plan.exactRows).toHaveLength(1);
  });
});
