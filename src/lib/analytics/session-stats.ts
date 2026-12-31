/**
 * Reads what the Sessions numbers need for a date range (server only, service key) and counts it with
 * calcSessions. Shared by the Sessions tab, the target cards and the WhatsApp reports, so they always agree.
 */
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { stageKind } from "@/lib/analytics/oneone-results";
import { calcSessions, type CalcMove, type CalcRow, type CalcSession, type Entry } from "@/lib/analytics/sessions-calc";

export interface Person {
  name: string;
  role: string | null;
  stage: string;
  stageColor: string;
}

export async function inChunks<T>(ids: string[], run: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await run(ids.slice(i, i + 300));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
}

/** India-time day → [start, end) as ISO. */
export function dayRange(fromDay: string, toDay: string): { from: string; to: string } {
  return { from: new Date(`${fromDay}T00:00:00+05:30`).toISOString(), to: new Date(Date.parse(`${toDay}T00:00:00+05:30`) + 86_400_000).toISOString() };
}

export interface Stats {
  interviewers: { id: number; name: string; color: string; is_active: boolean }[];
  rows: CalcRow[];
  total: CalcRow;
  cells: Record<string, Entry[]>;
  daily: { day: string; byInterviewer: Record<string, number> }[];
  people: Record<string, Person>;
  movesLogged: boolean;
  loiStageIds: number[];
}

export async function loadStats(
  db: SupabaseClient,
  a: { from: string; to: string; role?: "HOS" | "ZBM" | null; only?: number | null; people?: boolean },
): Promise<Stats> {
  const sessions: CalcSession[] = [];
  for (let offset = 0; offset < 50_000; offset += 1000) {
    let q = db.from("one_one_sessions").select("id, candidate_id, interviewer_id, role, start_at, outcome").eq("canceled", false).gte("start_at", a.from).lt("start_at", a.to).order("start_at").range(offset, offset + 999);
    if (a.role) q = q.eq("role", a.role);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    sessions.push(...((data ?? []) as CalcSession[]));
    if (!data || data.length < 1000) break;
  }

  let moves: CalcMove[] = [];
  let movesLogged = true;
  {
    let q = db.from("one_one_session_moves").select("session_id, candidate_id, role, from_interviewer_id, to_interviewer_id, from_start, from_outcome, source").gte("from_start", a.from).lt("from_start", a.to).limit(10_000);
    if (a.role) q = q.eq("role", a.role);
    const { data, error } = await q;
    if (error) movesLogged = false;
    else moves = (data ?? []) as CalcMove[];
  }

  const [{ data: stages }, { data: ivs }] = await Promise.all([
    db.from("stages").select("id, name, position, color"),
    db.from("interviewers").select("id, name, color, is_active").order("name"),
  ]);
  const loiPos = (stages ?? []).filter((s) => /^loi sent/i.test(s.name as string)).map((s) => s.position as number)[0] ?? null;
  const stageById = new Map((stages ?? []).map((s) => [s.id as number, s as { id: number; name: string; position: number; color: string }]));
  const loiStageIds = (stages ?? []).filter((s) => stageKind(s.name as string, s.position as number, loiPos) === "loi").map((s) => s.id as number);

  // LOIs sent in the dates: moves to an LOI stage (Activity Log), credited to the interviewer at that moment.
  let loiEvents: { candidate_id: string; interviewer_id: number | null; at: string }[] = [];
  if (loiStageIds.length) {
    let q = db
      .from("activity_log")
      .select("candidate_id, from_interviewer_id, to_interviewer_id, at, role")
      .eq("action", "stage_change")
      .in("to_stage_id", loiStageIds)
      .gte("at", a.from)
      .lt("at", a.to)
      .not("candidate_id", "is", null)
      .limit(10_000);
    if (a.role) q = q.eq("role", a.role);
    const { data } = await q;
    loiEvents = ((data ?? []) as { candidate_id: string; from_interviewer_id: number | null; to_interviewer_id: number | null; at: string }[]).map((l) => ({
      candidate_id: l.candidate_id,
      interviewer_id: l.to_interviewer_id ?? l.from_interviewer_id ?? null,
      at: l.at,
    }));
  }

  const ids = [...new Set([...sessions.map((s) => s.candidate_id), ...moves.map((m) => m.candidate_id), ...loiEvents.map((l) => l.candidate_id)])];
  const cands = await inChunks<{ id: string; name: string; role: string | null; stage_id: number; interviewer_id: number | null }>(ids, (c) =>
    db.from("candidates").select("id, name, role, stage_id, interviewer_id").in("id", c),
  );
  const people: Record<string, Person> = {};
  const loi = new Set<string>();
  const currentIv = new Map<string, number | null>();
  for (const c of cands) {
    const st = stageById.get(c.stage_id);
    people[c.id] = { name: c.name, role: c.role, stage: st?.name ?? "", stageColor: st?.color ?? "#94a3b8" };
    currentIv.set(c.id, c.interviewer_id);
    if (st && stageKind(st.name, st.position, loiPos) === "loi") loi.add(c.id);
  }
  // An LOI logged without an interviewer: use the person's interviewer now, if they have one.
  loiEvents = loiEvents.map((l) => (l.interviewer_id == null ? { ...l, interviewer_id: currentIv.get(l.candidate_id) ?? null } : l));

  const r = calcSessions(sessions, moves, (id) => loi.has(id), Date.now(), loiEvents);
  let { rows, total, cells } = r;
  if (a.only != null) {
    rows = rows.filter((x) => x.id === a.only);
    total = rows[0] ?? { ...total, counts: Object.fromEntries(Object.keys(total.counts).map((k) => [k, 0])) as CalcRow["counts"] };
    cells = Object.fromEntries(Object.entries(cells).filter(([k]) => k.startsWith(`${a.only}|`)));
  }
  if (a.people !== false) {
    const shown = new Set(Object.values(cells).flatMap((es) => es.map((e) => e.candidate_id)));
    for (const id of Object.keys(people)) if (!shown.has(id)) delete people[id];
  }
  return {
    interviewers: (ivs ?? []) as Stats["interviewers"],
    rows,
    total,
    cells,
    daily: r.daily,
    people: a.people === false ? {} : people,
    movesLogged,
    loiStageIds,
  };
}
