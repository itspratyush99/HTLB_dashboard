import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readSheet } from "@/lib/naukri/read";
import { countTestRows, ctcToLakhs, parseTestFile, planNewPeople, planTestResults, readTestStatus, roleFromFileName, toNewCandidate, type FoundCandidate, type FoundCandidate as FC } from "./parse";

const csv = (text: string) => {
  const b = new TextEncoder().encode(text);
  return parseTestFile(readSheet(b.buffer as ArrayBuffer, "t.csv"));
};

const header = '"Candidate ID","Name","Mobile","Access approved","Assessment status","Percentage"\n';

describe("reading a test-results file", () => {
  it("finds the columns and cleans mobiles", () => {
    const f = csv(header + '"HTLB-1","Ravi","+91 98765 43210","Yes","Submitted","95"\n"HTLB-2","Asha","12345","Yes","Submitted","40"\n');
    expect(f.rows).toMatchObject([{ rowNumber: 2, name: "Ravi", phone: "9876543210", percentage: 95, status: "Submitted", candidateId: "HTLB-1" }]);
    expect(f.rows).toHaveLength(1);
    expect(f.errors[0]).toMatchObject({ rowNumber: 3, name: "Asha" });
  });
  it("keeps a repeated mobile once", () => {
    const f = csv(header + '"1","A","9876543210","Yes","Submitted","90"\n"2","A","9876543210","Yes","Submitted","90"\n');
    expect(f.rows).toHaveLength(1);
    expect(f.duplicatesInFile).toBe(1);
  });
  it("rejects a file without a mobile column", () => {
    expect(csv('"Name","Email"\n"A","a@x.com"\n').missingColumns).toEqual(["Mobile"]);
  });
});

describe("who moves", () => {
  const cand = (o: Partial<FoundCandidate>): FoundCandidate => ({
    id: "c", role: "ZBM", name: "X", primary_phone: "9876543210", stage_id: 1, stage_name: "Shortlisted", stage_position: 1, tag_name: "48h", ...o,
  });
  const file = csv(header + '"1","A","9876543210","Yes","Submitted","95"\n"2","B","9123456789","Yes","Submitted","30"\n"3","C","9000000001","Yes","Submitted","80"\n"4","D","9000000002","Yes","Submitted","88"\n');
  const opts = { shortlistedStageId: 1, targetStage: { id: 2, name: "Test Cleared", position: 2 }, passMark: null };

  it("moves Shortlisted people whatever their tag, in both roles, and leaves the rest", () => {
    const found = [
      cand({ id: "a1" }),
      cand({ id: "a2", role: "HOS", tag_name: null }), // same person in HOS → also moves
      cand({ id: "b", primary_phone: "9123456789", tag_name: "Hold" }),
      cand({ id: "c", primary_phone: "9000000001", stage_id: 4, stage_name: "1:1 Aligned", stage_position: 4 }), // already further
    ];
    const p = planTestResults(file, found, opts);
    expect(p.toMove.map((x) => x.candidate.id)).toEqual(["a1", "a2", "b"]);
    expect(p.alreadyMoved.map((x) => x.candidate.id)).toEqual(["c"]);
    expect(p.notFound.map((r) => r.name)).toEqual(["D"]);
  });

  it("applies an optional pass mark", () => {
    const p = planTestResults(file, [cand({ id: "a1" }), cand({ id: "b", primary_phone: "9123456789" })], { ...opts, passMark: 50 });
    expect(p.toMove.map((x) => x.candidate.id)).toEqual(["a1"]);
    expect(p.belowPassMark.map((x) => x.row.name)).toEqual(["B"]);
  });
});

// Your real assessment exports (only present on a machine that has them in samples/).
for (const [label, file] of [["HOS", "samples/HTLB-HOS-assessment-results.csv"], ["ZBM", "samples/HTLB-ZBM-assessment-results.csv"]] as const) {
  const p = path.resolve(__dirname, "../../..", file);
  describe.runIf(existsSync(p))(`real ${label} assessment file`, () => {
    it("reads every row with a valid mobile and a percentage", () => {
      const buf = readFileSync(p);
      const f = parseTestFile(readSheet(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, file));
      expect(f.missingColumns).toEqual([]);
      expect(f.errors).toEqual([]);
      expect(f.rows.length).toBe(label === "HOS" ? 310 : 138);
      expect(f.rows.every((r) => /^[6-9]\d{9}$/.test(r.phone) && r.percentage !== null)).toBe(true);
    });
  });
}

describe("adding people who aren't in the tracker", () => {
  const full = '"Candidate ID","Name","Mobile","Percentage","Current City","Current CTC (₹ LPA)","Current Designation"\n';
  const f = csv(full + '"1","Sharad  Gupta","8218654588","80","Chandigarh","10.35","TSM"\n"2","Md Irshad","7777090297","100","Mumbai","3600000","Divisional Head"\n"3","","9000000003","90","","",""\n');
  it("reads city, CTC (lakhs or rupees) and designation", () => {
    expect(f.rows[0]).toMatchObject({ city: "Chandigarh", designation: "TSM", ctcLakhs: 10.35 });
    expect(f.rows[1].ctcLakhs).toBe(36);
    expect(ctcToLakhs("abc")).toBeNull();
    expect(ctcToLakhs("12 LPA")).toBe(12);
  });
  it("adds new names, holds back same names and rows without a name", () => {
    const same = [{ id: "x", name: "Md Irshad", name_norm: "md irshad", primary_phone: "9999999999", stage_name: "Shortlisted" }];
    const p = planNewPeople(f.rows, same, false);
    expect(p.toAdd.map((r) => r.name)).toEqual(["Sharad Gupta"]);
    expect(p.sameName.map((s) => s.row.name)).toEqual(["Md Irshad"]);
    expect(p.noName).toHaveLength(1);
    expect(planNewPeople(f.rows, same, true).toAdd).toHaveLength(2);
    expect(toNewCandidate(f.rows[0])).toMatchObject({ name: "Sharad Gupta", name_norm: "sharad gupta", primary_phone: "8218654588", salary_lakhs: 10.35, current_location: "Chandigarh" });
  });
  it("detects the role from the file name", () => {
    expect(roleFromFileName("HTLB-ZBM-assessment-results.csv")).toBe("ZBM");
    expect(roleFromFileName("HTLB-HOS-assessment-results (1).csv")).toBe("HOS");
    expect(roleFromFileName("results.csv")).toBeNull();
  });
});

// ---- Orchid: submitted / in progress / not started -------------------------------------------

describe("test status from the assessment export", () => {
  it("reads the website's words", () => {
    expect(readTestStatus("Submitted", 20, 85)).toBe("submitted");
    expect(readTestStatus("In Progress", 7, null)).toBe("in_progress");
    expect(readTestStatus("In Progress", 0, null)).toBe("not_started"); // logged in, never answered
    expect(readTestStatus("In Progress", null, null)).toBe("not_started");
    expect(readTestStatus("Not Started", null, null)).toBe("not_started");
    expect(readTestStatus("Completed", 20, 40)).toBe("submitted");
  });
  it("older files without a status column: everyone counts as submitted, as before", () => {
    expect(readTestStatus(null, null, 70)).toBe("submitted");
    expect(readTestStatus(null, null, null)).toBe("submitted");
  });
});

describe("test file → stages", () => {
  const csv =
    '"Candidate ID","Name","Mobile","Access approved","Assessment status","Questions attempted","Correct","Incorrect","Unanswered","Marks","Percentage","Submitted (IST)","HR decision"\n' +
    '"A1","Sub Pass","9000000001","Yes","Submitted","20","17","3","0","17","85","11 Dec 2026, 12:20 pm IST","Pending"\n' +
    '"A2","Sub Low","9000000002","Yes","Submitted","20","11","9","0","11","55","11 Dec 2026, 12:22 pm IST","Pending"\n' +
    '"A3","Doing It","9000000003","Yes","In Progress","7","","","13","","","—","Pending"\n' +
    '"A4","Never Began","9000000004","Yes","In Progress","0","","","20","","","—","Pending"\n' +
    '"A5","Was Doing Now Done","9000000005","Yes","Submitted","20","20","0","0","20","100","10 Dec 2026, 9:00 pm IST","Pending"\n' +
    '"A6","Already Further","9000000006","Yes","In Progress","3","","","17","","","—","Pending"\n' +
    '"A7","New Person","9000000007","Yes","In Progress","0","","","20","","","—","Pending"\n';
  const file = parseTestFile(readSheet(new TextEncoder().encode(csv).buffer as ArrayBuffer, "HTLB-HOS-assessment-results.csv"));
  const S = { short: 1, ns: 10, ip: 11, cleared: 2, faq: 3 };
  const pos: Record<number, number> = { 1: 1, 10: 2, 11: 3, 2: 4, 3: 5 };
  const cand = (phone: string, stage: number): FC => ({
    id: `c${phone.slice(-1)}`, role: "HOS", name: phone, primary_phone: phone, stage_id: stage, stage_name: String(stage), stage_position: pos[stage], tag_name: null,
  });
  const found = [
    cand("9000000001", S.short), cand("9000000002", S.short), cand("9000000003", S.short), cand("9000000004", S.short),
    cand("9000000005", S.ip), cand("9000000006", S.faq),
  ];
  const opts = {
    shortlistedStageId: S.short,
    targetStage: { id: S.cleared, name: "JD and Assessment Test Cleared", position: 4 },
    progressStages: { not_started: { id: S.ns, name: "Test Not Started", position: 2 }, in_progress: { id: S.ip, name: "Test In Progress", position: 3 } },
    passMark: null,
  };

  it("reads answered, submitted time and status", () => {
    expect(file.rows.map((r) => [r.testStatus, r.attempted, r.submittedAt])).toEqual([
      ["submitted", 20, "11 Dec 2026, 12:20 pm IST"],
      ["submitted", 20, "11 Dec 2026, 12:22 pm IST"],
      ["in_progress", 7, null],
      ["not_started", 0, null],
      ["submitted", 20, "10 Dec 2026, 9:00 pm IST"],
      ["in_progress", 3, null],
      ["not_started", 0, null],
    ]);
    expect(countTestRows(file.everyone)).toEqual({ total: 7, submitted: 3, passed: 2, in_progress: 2, not_started: 2 });
  });
  it("everyone who submitted goes to Test Cleared (any score); the others to their stage; only forward", () => {
    const plan = planTestResults(file, found, opts);
    expect(plan.toMove.map((m) => [m.row.name, m.target.name])).toEqual([
      ["Sub Pass", "JD and Assessment Test Cleared"],
      ["Sub Low", "JD and Assessment Test Cleared"],
      ["Doing It", "Test In Progress"],
      ["Never Began", "Test Not Started"],
      ["Was Doing Now Done", "JD and Assessment Test Cleared"], // In Progress → Cleared
    ]);
    expect(plan.alreadyMoved.map((m) => m.row.name)).toEqual(["Already Further"]); // in FAQ: never back
    expect(plan.notFound.map((r) => r.name)).toEqual(["New Person"]);
  });
  it("never moves backwards: someone in Test In Progress whose row says not started stays", () => {
    const plan = planTestResults(file, [cand("9000000004", S.ip)], opts);
    expect(plan.toMove).toHaveLength(0);
    expect(plan.alreadyMoved.map((m) => m.row.name)).toEqual(["Never Began"]);
  });
  it("without the new stages (database not updated), people still doing the test stay put", () => {
    const plan = planTestResults(file, found, { ...opts, progressStages: { in_progress: null, not_started: null } });
    expect(plan.toMove.map((m) => m.row.name)).toEqual(["Sub Pass", "Sub Low"]);
    expect(plan.waiting.map((w) => w.row.name)).toEqual(["Doing It", "Never Began", "Already Further", "New Person"]);
  });
});
