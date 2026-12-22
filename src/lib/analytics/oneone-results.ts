/**
 * 1:1 results per interviewer for a date range (Analytics page). Pure: the server reads the rows.
 *
 *   Total aligned   sessions booked in the range (not cancelled)
 *   Sessions taken  sessions that happened: Selected or Rejected pressed, or the time has passed and the
 *                   person is now at Selected, LOI Sent or later, or Rejected (they attended)
 *   No-show         sessions marked No-show
 *   Rejected        people from these sessions now at Rejected
 *   LOI sent        people from these sessions now at LOI Sent or later (not Rejected / No-show)
 *   LOI %           LOI sent ÷ sessions taken
 *   Taken again     extra sessions: sessions beyond each person's first in the range (rebooked, moved…)
 *
 * People count once, for the interviewer of their latest session in the range, so the Total column is
 * the sum of the others.
 */

export interface ResultSession {
  candidate_id: string;
  interviewer_id: number | null;
  start_at: string;
  outcome: "selected" | "rejected" | "no_show" | null;
}

/** What the person's current stage means here. */
export type StageKind = "attended" | "loi" | "rejected" | "no_show" | "other";

export interface ResultColumn {
  id: number | null;
  name: string;
  color: string;
  aligned: number;
  taken: number;
  noShow: number;
  rejected: number;
  loi: number;
  loiPct: number | null;
  again: number;
}

export function stageKind(name: string, position: number, loiPosition: number | null): StageKind {
  const n = name.trim().toLowerCase();
  if (n === "rejected") return "rejected";
  if (n === "no-show" || n === "no show") return "no_show";
  if (loiPosition !== null && position >= loiPosition) return "loi";
  if (n === "selected") return "attended";
  return "other";
}

export function oneOneResults(
  sessions: ResultSession[],
  kindOf: (candidateId: string) => StageKind,
  interviewers: { id: number; name: string; color: string }[],
  now = Date.now(),
): { columns: ResultColumn[]; total: ResultColumn } {
  const blank = (id: number | null, name: string, color: string): ResultColumn => ({ id, name, color, aligned: 0, taken: 0, noShow: 0, rejected: 0, loi: 0, loiPct: null, again: 0 });
  const cols = new Map<number | null, ResultColumn>();
  const col = (id: number | null) => {
    let c = cols.get(id);
    if (!c) {
      const iv = interviewers.find((i) => i.id === id);
      c = blank(id, iv?.name ?? "No interviewer", iv?.color ?? "#94a3b8");
      cols.set(id, c);
    }
    return c;
  };

  const seen = new Map<string, number>(); // sessions per person per interviewer
  const latest = new Map<string, ResultSession>(); // each person's latest session
  for (const s of [...sessions].sort((a, b) => a.start_at.localeCompare(b.start_at))) {
    const c = col(s.interviewer_id);
    c.aligned++;
    const kind = kindOf(s.candidate_id);
    const past = Date.parse(s.start_at) <= now;
    if (s.outcome === "selected" || s.outcome === "rejected" || (!s.outcome && past && (kind === "attended" || kind === "loi" || kind === "rejected"))) c.taken++;
    if (s.outcome === "no_show") c.noShow++;
    const k = `${s.interviewer_id}|${s.candidate_id}`;
    seen.set(k, (seen.get(k) ?? 0) + 1);
    if (seen.get(k)! > 1) c.again++;
    latest.set(s.candidate_id, s);
  }
  for (const [cid, s] of latest) {
    const kind = kindOf(cid);
    if (kind === "loi") col(s.interviewer_id).loi++;
    if (kind === "rejected") col(s.interviewer_id).rejected++;
  }

  const order = (c: ResultColumn) => interviewers.findIndex((i) => i.id === c.id) + 1 || 999;
  const columns = [...cols.values()].filter((c) => c.aligned > 0).sort((a, b) => b.aligned - a.aligned || order(a) - order(b));
  const total = blank(null, "Total", "");
  for (const c of columns) {
    c.loiPct = c.taken ? c.loi / c.taken : null;
    for (const k of ["aligned", "taken", "noShow", "rejected", "loi", "again"] as const) total[k] += c[k];
  }
  total.loiPct = total.taken ? total.loi / total.taken : null;
  return { columns, total };
}
