"use server";

/**
 * Sessions calculator. Admins and full team members see every interviewer; an interviewer login sees
 * only their own numbers and candidates. Read with the server's key after that check.
 */
import { sessionScope } from "@/lib/analytics/scope";
import { serviceClient } from "@/lib/oneone/sync";
import type { CalcRow, Entry } from "@/lib/analytics/sessions-calc";
import { dayRange, inChunks, loadStats, type Person } from "@/lib/analytics/session-stats";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
type Fail = { ok: false; error: string };

export type { Person };
export interface Step {
  at: string;
  interviewer_id: number | null;
  label: "Selected" | "Rejected" | "No-show" | "Not marked" | "Upcoming" | "Moved" | "LOI sent";
  to?: number | null;
  recovered?: boolean;
}



export async function getSessionStats(input: { from: string; to: string; role: "HOS" | "ZBM" | null }): Promise<
  | {
      ok: true;
      only: number | null;
      interviewers: { id: number; name: string; color: string }[];
      rows: CalcRow[];
      total: CalcRow;
      cells: Record<string, Entry[]>;
      daily: { day: string; byInterviewer: Record<string, number> }[];
      people: Record<string, Person>;
      journeys: Record<string, Step[]>;
      movesLogged: boolean;
    }
  | Fail
> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  if (!DAY.test(input.from) || !DAY.test(input.to) || input.from > input.to) return { ok: false, error: "Choose a date range." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };

  try {
    const { from: fromIso, to: toIso } = dayRange(input.from, input.to);
    const st = await loadStats(db, { from: fromIso, to: toIso, role: input.role, only: sc.only });
    const { rows, total, cells, people, movesLogged, loiStageIds } = st;
    const shown = new Set(Object.keys(people));

    // Each person's whole 1:1 path (any date): sessions, overwritten results, moves, LOI.
    const pids = [...shown];
    const [allSess, allMoves, loiLog] = await Promise.all([
      inChunks<{ candidate_id: string; interviewer_id: number | null; start_at: string; outcome: string | null }>(pids, (c) =>
        db.from("one_one_sessions").select("candidate_id, interviewer_id, start_at, outcome").eq("canceled", false).in("candidate_id", c),
      ),
      movesLogged
        ? inChunks<{ candidate_id: string; from_interviewer_id: number | null; to_interviewer_id: number | null; from_start: string; from_outcome: string | null; source: string }>(pids, (c) =>
            db.from("one_one_session_moves").select("candidate_id, from_interviewer_id, to_interviewer_id, from_start, from_outcome, source").in("candidate_id", c),
          )
        : Promise.resolve([]),
      loiStageIds.length
        ? inChunks<{ candidate_id: string; at: string }>(pids, (c) =>
            db.from("activity_log").select("candidate_id, at").eq("action", "stage_change").in("to_stage_id", loiStageIds).in("candidate_id", c),
          )
        : Promise.resolve([]),
    ]);
    const LABEL: Record<string, Step["label"]> = { selected: "Selected", rejected: "Rejected", no_show: "No-show" };
    const journeys: Record<string, Step[]> = {};
    const push = (cid: string, st: Step) => (journeys[cid] ??= []).push(st);
    const now = Date.now();
    for (const s of allSess) push(s.candidate_id, { at: s.start_at, interviewer_id: s.interviewer_id, label: s.outcome ? LABEL[s.outcome] : Date.parse(s.start_at) <= now ? "Not marked" : "Upcoming" });
    for (const m of allMoves) {
      if (m.from_outcome) push(m.candidate_id, { at: m.from_start, interviewer_id: m.from_interviewer_id, label: LABEL[m.from_outcome], recovered: m.source === "recovered" || undefined });
      else if (m.to_interviewer_id !== m.from_interviewer_id) push(m.candidate_id, { at: m.from_start, interviewer_id: m.from_interviewer_id, label: "Moved", to: m.to_interviewer_id });
    }
    const firstLoi = new Map<string, string>();
    for (const l of loiLog) if (!firstLoi.has(l.candidate_id) || l.at < firstLoi.get(l.candidate_id)!) firstLoi.set(l.candidate_id, l.at);
    for (const [cid, at] of firstLoi) push(cid, { at, interviewer_id: null, label: "LOI sent" });
    for (const k of Object.keys(journeys)) journeys[k].sort((a, b) => a.at.localeCompare(b.at));

    return { ok: true, only: sc.only, interviewers: st.interviewers, rows, total, cells, daily: st.daily, people, journeys, movesLogged };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** For the reminder on the 1:1 tab: past sessions nobody has marked yet (own for an interviewer login). */
export async function notMarkedCount(): Promise<{ ok: true; count: number } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  let q = db
    .from("one_one_sessions")
    .select("id", { count: "exact", head: true })
    .eq("canceled", false)
    .is("outcome", null)
    .lt("start_at", new Date(Date.now() - 15 * 60_000).toISOString())
    .gte("start_at", new Date(Date.now() - 30 * 86_400_000).toISOString());
  if (sc.only !== null) q = q.eq("interviewer_id", sc.only);
  const { count, error } = await q;
  if (error) return { ok: false, error: error.message };
  return { ok: true, count: count ?? 0 };
}
