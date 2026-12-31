/**
 * Sessions calculator (release "Zinnia"). Pure: the server reads the rows, this counts them.
 *
 * Every 1:1 counts for the interviewer it was with (per session, by session date):
 *   Aligned      sessions with them in the range (a No-show that was later rescheduled still counts here)
 *   Taken        Selected + Rejected
 *   Selected / Rejected / No-show   the button pressed on the session
 *   Not marked   time has passed, no button pressed yet
 *   Upcoming     still to happen
 *   Moved away   booked with them, moved to someone else before it happened (not in Aligned)
 *   LOI          people they marked Selected who are now at LOI Sent or later (credit goes to the
 *                person's latest Selected session)
 *   LOI sent     people moved to LOI Sent in the dates, credited to their interviewer at that moment
 *                (whenever their 1:1 was; no interviewer → the "No interviewer" row)
 */

export type Outcome = "selected" | "rejected" | "no_show" | null;
export type Metric = "aligned" | "taken" | "selected" | "rejected" | "noShow" | "notMarked" | "upcoming" | "movedAway" | "loi" | "loiSent";
export const METRICS: Metric[] = ["aligned", "taken", "selected", "rejected", "noShow", "notMarked", "upcoming", "movedAway", "loi", "loiSent"];

export interface CalcSession {
  id: string;
  candidate_id: string;
  interviewer_id: number | null;
  role: string | null;
  start_at: string;
  outcome: Outcome;
}

export interface CalcMove {
  session_id: string | null;
  candidate_id: string;
  role: string | null;
  from_interviewer_id: number | null;
  to_interviewer_id: number | null;
  from_start: string;
  from_outcome: Outcome;
  source: "move" | "recovered";
}

/** One line behind a number: which person, which 1:1. */
export interface Entry {
  candidate_id: string;
  session_id: string | null;
  interviewer_id: number | null;
  at: string;
  result: "selected" | "rejected" | "no_show" | "not_marked" | "upcoming" | "moved" | "loi_sent";
  recovered?: boolean;
}

export interface CalcRow {
  id: number | null;
  counts: Record<Metric, number>;
  showUpPct: number | null; // taken ÷ (taken + no-show)
  loiPct: number | null; // LOI ÷ selected
}

const zero = (): Record<Metric, number> => ({ aligned: 0, taken: 0, selected: 0, rejected: 0, noShow: 0, notMarked: 0, upcoming: 0, movedAway: 0, loi: 0, loiSent: 0 });
const IST_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" });
export const istDay = (iso: string) => IST_DAY.format(new Date(iso));

export function calcSessions(
  sessions: CalcSession[],
  moves: CalcMove[],
  hasLoi: (candidateId: string) => boolean,
  now = Date.now(),
  loiEvents: { candidate_id: string; interviewer_id: number | null; at: string }[] = [],
): { rows: CalcRow[]; total: CalcRow; cells: Record<string, Entry[]>; daily: { day: string; byInterviewer: Record<string, number> }[] } {
  const rows = new Map<number | null, CalcRow>();
  const cells: Record<string, Entry[]> = {};
  const daily = new Map<string, Record<string, number>>();
  const row = (id: number | null) => {
    let r = rows.get(id);
    if (!r) rows.set(id, (r = { id, counts: zero(), showUpPct: null, loiPct: null }));
    return r;
  };
  const add = (id: number | null, m: Metric, e: Entry) => {
    row(id).counts[m]++;
    (cells[`${id}|${m}`] ??= []).push(e);
  };
  const aligned = (id: number | null, e: Entry) => {
    add(id, "aligned", e);
    const d = (daily.get(istDay(e.at)) ?? {}) as Record<string, number>;
    d[String(id)] = (d[String(id)] ?? 0) + 1;
    daily.set(istDay(e.at), d);
  };
  const result = (id: number | null, outcome: Outcome, e: Entry) => {
    if (outcome === "selected" || outcome === "rejected") add(id, "taken", e);
    if (outcome === "selected") add(id, "selected", e);
    if (outcome === "rejected") add(id, "rejected", e);
    if (outcome === "no_show") add(id, "noShow", e);
  };

  // 1. The sessions as they are now.
  const latestSelected = new Map<string, Entry>();
  for (const s of sessions) {
    const past = Date.parse(s.start_at) <= now;
    const res: Entry["result"] = s.outcome ?? (past ? "not_marked" : "upcoming");
    const e: Entry = { candidate_id: s.candidate_id, session_id: s.id, interviewer_id: s.interviewer_id, at: s.start_at, result: res };
    aligned(s.interviewer_id, e);
    result(s.interviewer_id, s.outcome, e);
    if (!s.outcome) add(s.interviewer_id, past ? "notMarked" : "upcoming", e);
    if (s.outcome === "selected") {
      const prev = latestSelected.get(s.candidate_id);
      if (!prev || prev.at < s.start_at) latestSelected.set(s.candidate_id, e);
    }
  }

  // 2. What a move overwrote: a marked session that was rescheduled counts as it was; an unmarked one
  //    moved to someone else is "Moved away" for the first interviewer.
  for (const m of moves) {
    const base = { candidate_id: m.candidate_id, session_id: m.session_id, interviewer_id: m.from_interviewer_id, at: m.from_start, recovered: m.source === "recovered" || undefined };
    if (m.from_outcome) {
      const e: Entry = { ...base, result: m.from_outcome };
      aligned(m.from_interviewer_id, e);
      result(m.from_interviewer_id, m.from_outcome, e);
      if (m.from_outcome === "selected") {
        const prev = latestSelected.get(m.candidate_id);
        if (!prev || prev.at < m.from_start) latestSelected.set(m.candidate_id, e);
      }
    } else if (m.to_interviewer_id !== m.from_interviewer_id) {
      add(m.from_interviewer_id, "movedAway", { ...base, result: "moved" });
    }
  }

  for (const [cid, e] of latestSelected) if (hasLoi(cid)) add(e.interviewer_id, "loi", e);
  // 3. LOIs sent in the dates (one per person: their first move to LOI in the range).
  const firstLoi = new Map<string, { candidate_id: string; interviewer_id: number | null; at: string }>();
  for (const l of loiEvents) if (!firstLoi.has(l.candidate_id) || l.at < firstLoi.get(l.candidate_id)!.at) firstLoi.set(l.candidate_id, l);
  for (const l of firstLoi.values()) add(l.interviewer_id, "loiSent", { candidate_id: l.candidate_id, session_id: null, interviewer_id: l.interviewer_id, at: l.at, result: "loi_sent" });

  const total: CalcRow = { id: null, counts: zero(), showUpPct: null, loiPct: null };
  const finish = (r: CalcRow) => {
    const c = r.counts;
    r.showUpPct = c.taken + c.noShow ? c.taken / (c.taken + c.noShow) : null;
    r.loiPct = c.selected ? c.loi / c.selected : null;
  };
  const list = [...rows.values()].sort((a, b) => b.counts.aligned - a.counts.aligned);
  for (const r of list) {
    finish(r);
    for (const m of METRICS) total.counts[m] += r.counts[m];
  }
  finish(total);
  return {
    rows: list,
    total,
    cells,
    daily: [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, byInterviewer]) => ({ day, byInterviewer })),
  };
}
