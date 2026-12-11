/**
 * Test-results upload: reads the assessment export (CSV or Excel), finds each person in the tracker
 * by mobile number, and works out where each one goes (Orchid):
 *   • Submitted                         → "JD and Assessment Test Cleared" (everyone who submitted)
 *   • In Progress, 1+ questions answered → "Test In Progress"
 *   • In Progress, 0 answered (logged in, never started) → "Test Not Started"
 * People only ever move forward (Shortlisted → Not Started → In Progress → Cleared).
 *
 * Columns are found by name (from the real HTLB assessment export):
 *   "Mobile" (required), "Name", "Percentage", "Assessment status", "Questions attempted",
 *   "Submitted (IST)", "Candidate ID".
 * Pure functions: no database, so they can be unit-tested.
 */
import { normaliseName, parsePhones, plainText, type CellValue } from "@/lib/naukri/clean";
import type { SheetData } from "@/lib/naukri/read";
import type { Role } from "@/lib/naukri/types";

export type TestStatus = "submitted" | "in_progress" | "not_started";

export const TEST_STATUS_LABEL: Record<TestStatus, string> = {
  submitted: "Submitted",
  in_progress: "In progress",
  not_started: "Not started",
};

export interface TestRow {
  rowNumber: number;
  name: string | null;
  phone: string; // 10-digit mobile
  percentage: number | null;
  status: string | null; // as written in the file
  testStatus: TestStatus;
  attempted: number | null; // questions answered
  submittedAt: string | null; // as written in the file
  candidateId: string | null;
  // Extra details, used when the person is added to the tracker from this file.
  city: string | null;
  designation: string | null;
  ctcText: string | null;
  ctcLakhs: number | null;
  raw: Record<string, string | null>;
}

/** Every row of the file, matched or not (bad mobile, repeated mobile): the Test tab counts these, like the website. */
export interface TestEntry {
  name: string | null;
  phone: string; // as written when it isn't a valid mobile
  testStatus: TestStatus;
  attempted: number | null;
  percentage: number | null;
  submittedAt: string | null;
}

export interface TestFile {
  rows: TestRow[];
  everyone: TestEntry[];
  errors: { rowNumber: number; name: string | null; message: string }[];
  duplicatesInFile: number; // same mobile listed again (kept once)
  missingColumns: string[];
  hasPercentage: boolean;
}

const norm = (h: string) => h.toLowerCase().replace(/\s+/g, " ").trim();
const find = (headers: string[], tests: RegExp[]) => {
  for (const t of tests) {
    const h = headers.find((x) => t.test(norm(x)));
    if (h) return h;
  }
  return undefined;
};

export function parseTestFile(sheet: SheetData): TestFile {
  const h = sheet.headers;
  const col = {
    mobile: find(h, [/^mobile( number)?$/, /mobile/, /phone/, /contact/]),
    name: find(h, [/^name$/, /candidate name/, /full name/, /name/]),
    percentage: find(h, [/^percentage$/, /percent/, /^%$/, /score/]),
    status: find(h, [/assessment status/, /test status/, /^status$/]),
    attempted: find(h, [/questions attempted/, /^attempted$/, /attempted/]),
    submittedAt: find(h, [/^submitted/, /submitted (at|on)/, /submission/]),
    candidateId: find(h, [/candidate id/, /^id$/]),
    city: find(h, [/current city/, /^city$/, /current location/, /location/]),
    designation: find(h, [/current designation/, /designation/]),
    ctc: find(h, [/current ctc/, /ctc/, /salary/]),
  };
  if (!col.mobile) {
    return { rows: [], everyone: [], errors: [], duplicatesInFile: 0, missingColumns: ["Mobile"], hasPercentage: false };
  }

  const rows: TestRow[] = [];
  const everyone: TestEntry[] = [];
  const errors: TestFile["errors"] = [];
  const seen = new Set<string>();
  let duplicatesInFile = 0;
  for (const r of sheet.rows) {
    const v = (c: string | undefined): CellValue => (c ? r.values[c] : null);
    if (Object.values(r.values).every((x) => plainText(x) === null)) continue; // empty row
    const name = plainText(v(col.name));
    const phone = parsePhones(v(col.mobile)).primary;
    {
      const pctT = plainText(v(col.percentage));
      const pc = pctT !== null ? parseFloat(pctT.replace(/[%\s,]/g, "")) : NaN;
      const attT = plainText(v(col.attempted));
      const at = attT !== null ? parseInt(attT.replace(/\D/g, ""), 10) : NaN;
      const sub = plainText(v(col.submittedAt));
      const percentage = Number.isFinite(pc) ? pc : null;
      const attempted = Number.isFinite(at) ? at : null;
      everyone.push({
        name,
        phone: phone ?? plainText(v(col.mobile)) ?? "",
        testStatus: readTestStatus(plainText(v(col.status)), attempted, percentage),
        attempted,
        percentage,
        submittedAt: sub && !/^[—–-]+$/.test(sub) ? sub : null,
      });
    }
    if (!phone) {
      errors.push({ rowNumber: r.rowNumber, name, message: `No valid 10-digit mobile ("${plainText(v(col.mobile)) ?? ""}")` });
      continue;
    }
    if (seen.has(phone)) {
      duplicatesInFile++;
      continue;
    }
    seen.add(phone);
    const pctText = plainText(v(col.percentage));
    const pct = pctText !== null ? parseFloat(pctText.replace(/[%\s,]/g, "")) : NaN;
    const percentage = Number.isFinite(pct) ? pct : null;
    const attText = plainText(v(col.attempted));
    const att = attText !== null ? parseInt(attText.replace(/\D/g, ""), 10) : NaN;
    const attempted = Number.isFinite(att) ? att : null;
    const status = plainText(v(col.status));
    const submittedAt = plainText(v(col.submittedAt));
    rows.push({
      rowNumber: r.rowNumber,
      name,
      phone,
      percentage,
      status,
      testStatus: readTestStatus(status, attempted, percentage),
      attempted,
      submittedAt: submittedAt && !/^[—–-]+$/.test(submittedAt) ? submittedAt : null,
      candidateId: plainText(v(col.candidateId)),
      city: plainText(v(col.city)),
      designation: plainText(v(col.designation)),
      ctcText: plainText(v(col.ctc)),
      ctcLakhs: ctcToLakhs(plainText(v(col.ctc))),
      raw: Object.fromEntries(h.map((k) => [k, plainText(r.values[k])])),
    });
  }
  return { rows, everyone, errors, duplicatesInFile, missingColumns: [], hasPercentage: !!col.percentage };
}

/**
 * Where a row stands:
 *   "Submitted" / "Completed" → submitted;  "In Progress" → in progress, or not started when 0 questions
 *   were answered;  "Not started" → not started.  Without a status column (older exports), everyone in
 *   the file counts as submitted, as before.
 */
export function readTestStatus(status: string | null, attempted: number | null, percentage: number | null): TestStatus {
  const s = (status ?? "").toLowerCase();
  if (/not\s*started|not\s*attempted|yet to start|invited/.test(s)) return "not_started";
  if (/submit|complete|finish|done/.test(s)) return "submitted";
  if (/progress|started|ongoing|attempting|pending/.test(s)) return attempted !== null && attempted > 0 ? "in_progress" : "not_started";
  if (s) {
    // An unknown word: go by what the row shows.
    if (percentage !== null) return "submitted";
    if (attempted !== null) return attempted > 0 ? "in_progress" : "not_started";
  }
  return "submitted";
}

/** Counts for the Test tab and the preview (the whole file, matched or not). */
export function countTestRows(rows: Pick<TestRow, "testStatus" | "percentage">[], passPercent = 80) {
  const c = { total: rows.length, submitted: 0, passed: 0, in_progress: 0, not_started: 0 };
  for (const r of rows) {
    c[r.testStatus]++;
    if (r.testStatus === "submitted" && r.percentage !== null && r.percentage >= passPercent) c.passed++;
  }
  return c;
}

/** A tracker candidate found by mobile (from the find_candidates_by_phone database function). */
export interface FoundCandidate {
  id: string;
  role: Role;
  name: string;
  primary_phone: string;
  stage_id: number;
  stage_name: string;
  stage_position: number;
  tag_name: string | null;
}

export interface TargetStage {
  id: number;
  name: string;
  position: number;
}

export interface Move {
  row: TestRow;
  candidate: FoundCandidate;
  target: TargetStage;
}

export interface TestPlan {
  toMove: Move[]; // in Shortlisted / Test Not Started / Test In Progress → will move forward
  alreadyMoved: { row: TestRow; candidate: FoundCandidate }[]; // already in the right stage or further
  otherStage: { row: TestRow; candidate: FoundCandidate }[]; // in some other earlier stage → left alone
  belowPassMark: { row: TestRow; candidate: FoundCandidate | null }[]; // only when a pass mark is set
  waiting: { row: TestRow; candidate: FoundCandidate | null }[]; // in progress / not started, but no such stage set up
  notFound: TestRow[];
}

export interface PlanOptions {
  shortlistedStageId: number;
  /** Where submitted people go (JD and Assessment Test Cleared). */
  targetStage: TargetStage;
  /** Orchid's stages for people still doing the test. Missing (older database) = they stay put. */
  progressStages?: { in_progress: TargetStage | null; not_started: TargetStage | null };
  passMark: number | null;
}

/** The stage a row should end up in, or null when there is none for its status. */
export function targetFor(row: Pick<TestRow, "testStatus">, opts: PlanOptions): TargetStage | null {
  if (row.testStatus === "submitted") return opts.targetStage;
  return opts.progressStages?.[row.testStatus] ?? null;
}

/**
 * Decides what happens to each row.
 * • A person found in both ZBM and HOS is moved in both (as agreed).
 * • Only candidates at the start of the line move: Shortlisted, Test Not Started or Test In Progress;
 *   and only forward. Anyone already in the right stage or further is left alone, so uploading a
 *   cumulative file again is safe.
 * • passMark (optional): submitted people with a lower percentage are not moved.
 */
export function planTestResults(file: TestFile, found: FoundCandidate[], opts: PlanOptions): TestPlan {
  const byPhone = new Map<string, FoundCandidate[]>();
  for (const c of found) byPhone.set(c.primary_phone, [...(byPhone.get(c.primary_phone) ?? []), c]);
  const startStages = new Set<number>([
    opts.shortlistedStageId,
    ...[opts.progressStages?.in_progress?.id, opts.progressStages?.not_started?.id].filter((x): x is number => typeof x === "number"),
  ]);

  const plan: TestPlan = { toMove: [], alreadyMoved: [], otherStage: [], belowPassMark: [], waiting: [], notFound: [] };
  for (const row of file.rows) {
    const matches = byPhone.get(row.phone) ?? [];
    const target = targetFor(row, opts);
    const failed = row.testStatus === "submitted" && opts.passMark !== null && (row.percentage === null || row.percentage < opts.passMark);
    if (!matches.length) {
      if (failed) plan.belowPassMark.push({ row, candidate: null });
      else if (!target) plan.waiting.push({ row, candidate: null });
      else plan.notFound.push(row);
      continue;
    }
    for (const candidate of matches) {
      if (!target) plan.waiting.push({ row, candidate });
      else if (candidate.stage_id === target.id || candidate.stage_position > target.position) plan.alreadyMoved.push({ row, candidate });
      else if (!startStages.has(candidate.stage_id)) plan.otherStage.push({ row, candidate });
      else if (failed) plan.belowPassMark.push({ row, candidate });
      else plan.toMove.push({ row, candidate, target });
    }
  }
  return plan;
}

/**
 * "Current CTC (₹ LPA)": most people type lakhs (10.35), some type rupees (3600000).
 * Numbers of 1,000 or more are treated as rupees and converted to lakhs.
 */
export function ctcToLakhs(text: string | null): number | null {
  if (!text) return null;
  const n = parseFloat(text.replace(/[,₹\s]/g, "").replace(/(lpa|lakhs?|l)$/i, ""));
  if (!Number.isFinite(n) || n <= 0) return null;
  const lakhs = n >= 1000 ? n / 100000 : n;
  return lakhs > 0 && lakhs < 100000 ? Math.round(lakhs * 100) / 100 : null;
}

/** "HTLB-ZBM-assessment-results.csv" → ZBM. Null when the name has neither (or both). */
export function roleFromFileName(fileName: string): Role | null {
  const zbm = /zbm/i.test(fileName);
  const hos = /hos/i.test(fileName);
  return zbm === hos ? null : zbm ? "ZBM" : "HOS";
}

/** A saved candidate with the same name (from find_candidates_by_name). */
export interface SameNameCandidate {
  id: string;
  name: string;
  name_norm: string;
  primary_phone: string | null;
  stage_name: string;
}

export interface NewPeoplePlan<R extends { name: string | null } = TestRow> {
  toAdd: R[]; // not in the tracker → added from the file
  sameName: { row: R; matches: SameNameCandidate[] }[]; // same name already in this role → probably the same person
  noName: R[]; // no name in the file → can't be added
}

/**
 * People not in the tracker (by mobile). They are added to the chosen role, except:
 * • rows with no name, and
 * • rows whose name already exists in that role (probably the same person who used another mobile on
 *   Naukri). These are only added when includeSameName is ticked.
 */
export function planNewPeople<R extends { name: string | null }>(notFound: R[], sameNames: SameNameCandidate[], includeSameName: boolean): NewPeoplePlan<R> {
  const byName = new Map<string, SameNameCandidate[]>();
  for (const c of sameNames) byName.set(c.name_norm, [...(byName.get(c.name_norm) ?? []), c]);
  const plan: NewPeoplePlan<R> = { toAdd: [], sameName: [], noName: [] };
  for (const row of notFound) {
    if (!row.name) {
      plan.noName.push(row);
      continue;
    }
    const matches = byName.get(normaliseName(row.name)) ?? [];
    if (matches.length) {
      plan.sameName.push({ row, matches });
      if (includeSameName) plan.toAdd.push(row);
    } else plan.toAdd.push(row);
  }
  return plan;
}

/** What is sent to the database for each person added from the test file. */
export function toNewCandidate(row: TestRow) {
  const name = (row.name ?? "").replace(/\s+/g, " ").trim();
  return {
    name,
    name_norm: normaliseName(name),
    primary_phone: row.phone,
    phone_raw: row.raw ? (Object.entries(row.raw).find(([k]) => /mobile|phone/i.test(k))?.[1] ?? row.phone) : row.phone,
    current_location: row.city,
    designation: row.designation,
    salary_text: row.ctcText ? `${row.ctcText} (test file)` : null,
    salary_lakhs: row.ctcLakhs,
    raw: row.raw,
  };
}
