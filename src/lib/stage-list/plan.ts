/**
 * Stage-list upload: a CSV / Excel of people who reached a stage (e.g. LOI received).
 * Each row is found by name, then mobile, then email (same matching as the interviewer list),
 * and moved to the chosen stage. Pure functions, unit-tested.
 */
import { matchRow, type FoundPerson, type ListFile, type ListRow, type Pair } from "@/lib/interview-list/parse";
import type { Role } from "@/lib/naukri/types";

export interface StagePlan {
  toMove: Pair[]; // in an earlier stage → moved
  later: Pair[]; // in a later stage → moved only if "also move from later stages" is ticked
  already: Pair[]; // already in that stage
  similar: Pair[]; // only a similar name matched → used only if ticked
  ambiguous: { row: ListRow; matches: FoundPerson[] }[];
  notFound: ListRow[];
}

export function planStageList(
  file: ListFile,
  found: FoundPerson[],
  opts: { target: { id: number; position: number }; includeSimilar?: boolean; includeLater?: boolean; role?: Role | null },
): StagePlan {
  // A ZBM file only looks at ZBM candidates (role null = both).
  if (opts.role) found = found.filter((c) => c.role === opts.role);
  const plan: StagePlan = { toMove: [], later: [], already: [], similar: [], ambiguous: [], notFound: [] };
  for (const row of file.rows) {
    const m = matchRow(row, found);
    if (m.ambiguous) {
      plan.ambiguous.push({ row, matches: m.ambiguous });
      continue;
    }
    if (!m.pairs.length) {
      plan.notFound.push(row);
      continue;
    }
    if (m.similar) {
      plan.similar.push(...m.pairs);
      if (!opts.includeSimilar) continue;
    }
    for (const pair of m.pairs) {
      const c = pair.candidate;
      if (c.stage_id === opts.target.id) plan.already.push(pair);
      else if (c.stage_position > opts.target.position) plan.later.push(pair);
      else plan.toMove.push(pair);
    }
  }
  return plan;
}

/** The stage to suggest: one called "LOI Received" (any spelling), if there is one. */
export function suggestStage<T extends { id: number; name: string }>(stages: T[], fileName: string): T | null {
  const f = fileName.toLowerCase();
  // A stage named in the file name wins (e.g. "LOI_received_Nov.csv", "webinar_list.csv").
  const named = stages.filter((s) => {
    const words = s.name.toLowerCase().split(/[^a-z0-9:]+/).filter((w) => w.length > 2 || w === "loi");
    return words.length > 0 && words.every((w) => f.includes(w.replace(/[^a-z0-9]/g, "")));
  });
  if (named.length === 1) return named[0];
  return stages.find((s) => /loi/i.test(s.name) && /rec(ei|ie)ved|rcvd|received/i.test(s.name)) ?? null;
}
