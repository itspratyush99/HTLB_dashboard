"use server";

/**
 * Sessions calculator. Admins and full team members see every interviewer; an interviewer login sees
 * only their own numbers and candidates. Read with the server's key after that check.
 */
import { getCurrentProfile } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/oneone/sync";
import { calcSessions, type CalcMove, type CalcRow, type CalcSession, type Entry } from "@/lib/analytics/sessions-calc";
import { stageKind } from "@/lib/analytics/oneone-results";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
type Fail = { ok: false; error: string };

export interface Person {
  name: string;
  role: string | null;
  stage: string;
  stageColor: string;
}
export interface Step {
  at: string;
  interviewer_id: number | null;
  label: "Selected" | "Rejected" | "No-show" | "Not marked" | "Upcoming" | "Moved" | "LOI sent";
  to?: number | null;
  recovered?: boolean;
}

async function scope() {
  const me = await getCurrentProfile();
  if (!me) return { error: "Sign in first." } as const;
  if (me.is_admin || me.access === "full") return { only: null as number | null } as const;
  if (me.interviewer_id) return { only: me.interviewer_id as number } as const;
  return { error: "Your login isn't linked to an interviewer yet. Ask an admin." } as const;
}

async function inChunks<T>(ids: string[], run: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await run(ids.slice(i, i + 300));
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
  }
  return out;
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
  const sc = await scope();
  if ("error" in sc) return { ok: false, error: sc.error! };
  if (!DAY.test(input.from) || !DAY.test(input.to) || input.from > input.to) return { ok: false, error: "Choose a date range." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const from = `${input.from}T00:00:00+05:30`;
  const to = new Date(Date.parse(`${input.to}T00:00:00+05:30`) + 86_400_000).toISOString();

  try {
    const sessions: CalcSession[] = [];
    for (let offset = 0; offset < 50_000; offset += 1000) {
      let q = db.from("one_one_sessions").select("id, candidate_id, interviewer_id, role, start_at, outcome").eq("canceled", false).gte("start_at", from).lt("start_at", to).order("start_at").range(offset, offset + 999);
      if (input.role) q = q.eq("role", input.role);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      sessions.push(...((data ?? []) as CalcSession[]));
      if (!data || data.length < 1000) break;
    }

    let moves: CalcMove[] = [];
    let movesLogged = true;
    {
      let q = db.from("one_one_session_moves").select("session_id, candidate_id, role, from_interviewer_id, to_interviewer_id, from_start, from_outcome, source").gte("from_start", from).lt("from_start", to).limit(10_000);
      if (input.role) q = q.eq("role", input.role);
      const { data, error } = await q;
      if (error) movesLogged = false;
      else moves = (data ?? []) as CalcMove[];
    }

    const [{ data: stages }, { data: ivs }] = await Promise.all([
      db.from("stages").select("id, name, position, color"),
      db.from("interviewers").select("id, name, color").order("name"),
    ]);
    const loiPos = (stages ?? []).filter((s) => /^loi sent/i.test(s.name as string)).map((s) => s.position as number)[0] ?? null;
    const stageById = new Map((stages ?? []).map((s) => [s.id as number, s as { id: number; name: string; position: number; color: string }]));
    const loiStageIds = (stages ?? []).filter((s) => stageKind(s.name as string, s.position as number, loiPos) === "loi").map((s) => s.id as number);

    const ids = [...new Set([...sessions.map((s) => s.candidate_id), ...moves.map((m) => m.candidate_id)])];
    const cands = await inChunks<{ id: string; name: string; role: string | null; stage_id: number }>(ids, (c) => db.from("candidates").select("id, name, role, stage_id").in("id", c));
    const people: Record<string, Person> = {};
    const loi = new Set<string>();
    for (const c of cands) {
      const st = stageById.get(c.stage_id);
      people[c.id] = { name: c.name, role: c.role, stage: st?.name ?? "", stageColor: st?.color ?? "#94a3b8" };
      if (st && stageKind(st.name, st.position, loiPos) === "loi") loi.add(c.id);
    }

    const r = calcSessions(sessions, moves, (id) => loi.has(id));

    // An interviewer login: only their row and the people behind it.
    let { rows, total, cells } = r;
    if (sc.only !== null) {
      rows = rows.filter((x) => x.id === sc.only);
      total = rows[0] ?? { ...total, counts: Object.fromEntries(Object.keys(total.counts).map((k) => [k, 0])) as CalcRow["counts"] };
      cells = Object.fromEntries(Object.entries(cells).filter(([k]) => k.startsWith(`${sc.only}|`)));
    }
    const shown = new Set(Object.values(cells).flatMap((es) => es.map((e) => e.candidate_id)));
    for (const id of Object.keys(people)) if (!shown.has(id)) delete people[id];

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

    return { ok: true, only: sc.only, interviewers: (ivs ?? []) as { id: number; name: string; color: string }[], rows, total, cells, daily: r.daily, people, journeys, movesLogged };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** For the reminder on the 1:1 tab: past sessions nobody has marked yet (own for an interviewer login). */
export async function notMarkedCount(): Promise<{ ok: true; count: number } | Fail> {
  const sc = await scope();
  if ("error" in sc) return { ok: false, error: sc.error! };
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
