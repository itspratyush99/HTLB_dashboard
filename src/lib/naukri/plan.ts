/**
 * Combines the parsed file, the duplicate matches and the user's choices in the preview
 * into one "plan": what gets imported, what gets skipped, and the counts for Upload History.
 * Pure function: re-run it whenever the user changes a decision.
 */
import { classifyRows, type Classification, type ExistingCandidate } from "./dedupe";
import type { FlaggedRecord, ImportRequest, NoteRecord, UnassignedRecord } from "./import";
import type { ParseResult, ParsedRow, Role } from "./types";
import { inReviewBand, shortlistReasons, type ShortlistRules } from "./shortlist";

export type RoleDecision = Role | "skip";
export type FlagDecision = "skip" | "add";

export interface PlannedRow {
  parsed: ParsedRow;
  role: Role | null; // detected role, or the user's choice for an unassigned row; null = skipped
  classification: Classification | null; // null when the row has no role (or isn't shortlisted)
  notShortlisted?: string[]; // reasons, when the shortlisting rules turn the row away
  review?: boolean; // in the review band (e.g. HOS 12–24 LPA): imported only when picked by hand
  picked?: boolean; // a review-band row the user chose to add
}

export interface Plan {
  rows: PlannedRow[];
  newRows: PlannedRow[];
  exactRows: PlannedRow[];
  possibleRows: PlannedRow[];
  completeRows: PlannedRow[]; // fill in details of people added from a test file
  unassignedRows: PlannedRow[]; // role could not be detected (whatever the user chose)
  notShortlistedRows: PlannedRow[]; // turned away by the shortlisting rules: never imported
  reviewRows: PlannedRow[]; // review band (e.g. HOS 12–24 LPA): imported only the ones picked
  toImport: PlannedRow[];
  counts: {
    total: number;
    zbm: number;
    hos: number;
    importZbm: number;
    importHos: number;
    errors: number;
    possibleAdd: number;
    possibleSkip: number;
    unassignedSkipped: number;
    notShortlisted: number;
    notShortlistedZbm: number;
    notShortlistedHos: number;
    review: number;
    reviewPicked: number;
  };
}

export function buildPlan(
  parse: ParseResult,
  existing: ExistingCandidate[],
  roleDecisions: Record<number, RoleDecision>,
  flagDecisions: Record<number, FlagDecision>,
  rules: ShortlistRules | null = null, // null = no shortlisting (import everyone, as before)
  reviewPicks: Record<number, boolean> = {}, // review-band rows picked to add, by row number
): Plan {
  const withRole = parse.rows.map((parsed) => {
    const chosen = parsed.candidate.role ?? roleDecisions[parsed.rowNumber] ?? "skip";
    const role = chosen === "skip" ? null : chosen;
    const reasons = role && rules ? shortlistReasons(parsed.candidate, role, rules) : [];
    const review = !!(role && rules && reasons.length && inReviewBand(parsed.candidate, role, rules));
    const picked = review && !!reviewPicks[parsed.rowNumber];
    // A picked review-band row is treated as shortlisted (it still goes through the duplicate check).
    return { parsed, role, notShortlisted: reasons.length && !picked ? reasons : undefined, review: review || undefined, picked: picked || undefined };
  });

  // Only shortlisted rows go on to the duplicate check and the import.
  const assigned = withRole.filter((r) => r.role !== null && !r.notShortlisted);
  const classifications = classifyRows(
    assigned.map(({ parsed, role }) => ({
      role: role!,
      name: parsed.candidate.name,
      name_norm: parsed.candidate.name_norm,
      email_norm: parsed.candidate.email_norm,
      primary_phone: parsed.candidate.primary_phone,
      rowNumber: parsed.rowNumber,
    })),
    existing,
  );
  const byRow = new Map(assigned.map((r, i) => [r.parsed.rowNumber, classifications[i]]));
  const rows: PlannedRow[] = withRole.map((r) => ({ ...r, classification: byRow.get(r.parsed.rowNumber) ?? null }));

  const newRows = rows.filter((r) => r.classification?.kind === "new");
  const exactRows = rows.filter((r) => r.classification?.kind === "exact");
  const possibleRows = rows.filter((r) => r.classification?.kind === "possible");
  const completeRows = rows.filter((r) => r.classification?.kind === "complete");
  const unassignedRows = rows.filter((r) => r.parsed.candidate.role === null);
  const notShortlistedRows = rows.filter((r) => r.notShortlisted && !r.review);
  const reviewRows = rows.filter((r) => r.review);
  const decision = (r: PlannedRow) => flagDecisions[r.parsed.rowNumber] ?? "skip";
  const toImport = [...newRows, ...possibleRows.filter((r) => decision(r) === "add")].sort(
    (a, b) => a.parsed.rowNumber - b.parsed.rowNumber,
  );

  return {
    rows,
    newRows,
    exactRows,
    possibleRows,
    completeRows,
    unassignedRows,
    notShortlistedRows,
    reviewRows,
    toImport,
    counts: {
      total: parse.totalRows,
      zbm: rows.filter((r) => r.role === "ZBM").length,
      hos: rows.filter((r) => r.role === "HOS").length,
      importZbm: toImport.filter((r) => r.role === "ZBM").length,
      importHos: toImport.filter((r) => r.role === "HOS").length,
      errors: parse.errors.length,
      possibleAdd: possibleRows.filter((r) => decision(r) === "add").length,
      possibleSkip: possibleRows.filter((r) => decision(r) === "skip").length,
      unassignedSkipped: unassignedRows.filter((r) => r.role === null).length,
      notShortlisted: notShortlistedRows.length,
      notShortlistedZbm: notShortlistedRows.filter((r) => r.role === "ZBM").length,
      notShortlistedHos: notShortlistedRows.filter((r) => r.role === "HOS").length,
      review: reviewRows.length,
      reviewPicked: reviewRows.filter((r) => r.picked).length,
    },
  };
}

export function toImportRequest(
  plan: Plan,
  parse: ParseResult,
  file: { name: string; size: number },
  flagDecisions: Record<number, FlagDecision>,
  rulesText: string | null = null, // what the shortlisting rules were (null = off)
): ImportRequest {
  const flagged: FlaggedRecord[] = plan.possibleRows.map((r) => {
    const c = r.parsed.candidate;
    const matches = r.classification?.kind === "possible" ? r.classification.matches : [];
    return {
      row: r.parsed.rowNumber,
      name: c.name,
      phone: c.primary_phone,
      email: c.email,
      role: r.role!,
      matched: matches.map((m) =>
        m.source === "database"
          ? { id: m.id, name: m.name, stage: m.stage_name, from_file_row: null }
          : { id: null, name: m.name, stage: null, from_file_row: m.rowNumber },
      ),
      decision: flagDecisions[r.parsed.rowNumber] ?? "skip",
    };
  });
  const unassigned: UnassignedRecord[] = plan.unassignedRows.map((r) => ({
    row: r.parsed.rowNumber,
    name: r.parsed.candidate.name,
    job_title: r.parsed.candidate.job_title,
    decision: r.role ?? "skip",
  }));
  const warnings: NoteRecord[] = plan.toImport.flatMap((r) =>
    r.parsed.warnings.map((message) => ({ row: r.parsed.rowNumber, name: r.parsed.candidate.name, message })),
  );

  return {
    fileName: file.name,
    fileSize: file.size,
    candidates: plan.toImport.map((r) => ({ ...r.parsed.candidate, role: r.role!, rowNumber: r.parsed.rowNumber })),
    complete: plan.completeRows.map((r) => ({
      id: r.classification?.kind === "complete" ? r.classification.candidate.id : "",
      stage: r.classification?.kind === "complete" ? r.classification.candidate.stage_name : null,
      row: r.parsed.rowNumber,
      candidate: { ...r.parsed.candidate, role: r.role! },
    })),
    questions: parse.questions,
    counts: {
      total_rows: plan.counts.total,
      zbm_rows: plan.counts.zbm,
      hos_rows: plan.counts.hos,
      duplicates_skipped: plan.exactRows.length,
      flagged_count: plan.possibleRows.length,
      flagged_added: plan.counts.possibleAdd,
      flagged_skipped: plan.counts.possibleSkip,
      unassigned_count: plan.unassignedRows.length,
    },
    flagged,
    unassigned,
    errors: parse.errors,
    warnings,
    shortlist: {
      rules: rulesText,
      // Everyone not imported because of the rules: the hard "no"s and the review-band rows not picked.
      notShortlisted: [...plan.notShortlistedRows, ...plan.reviewRows.filter((r) => !r.picked)]
        .sort((a, b) => a.parsed.rowNumber - b.parsed.rowNumber)
        .map((r) => ({
        row: r.parsed.rowNumber,
        name: r.parsed.candidate.name,
        role: r.role!,
        location: r.parsed.candidate.current_location,
        salary_lakhs: r.parsed.candidate.salary_lakhs,
        experience: r.parsed.candidate.total_exp_text,
        reasons: r.review ? [...(r.notShortlisted ?? []), "In the review band, not picked"] : (r.notShortlisted ?? []),
      })),
      // Review-band people added by hand (e.g. HOS 12–24 LPA).
      picked: plan.reviewRows
        .filter((r) => r.picked)
        .map((r) => ({ row: r.parsed.rowNumber, name: r.parsed.candidate.name, role: r.role!, salary_lakhs: r.parsed.candidate.salary_lakhs })),
    },
  };
}
