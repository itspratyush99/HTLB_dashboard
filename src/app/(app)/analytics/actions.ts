"use server";

/**
 * 1:1 results per interviewer (Analytics page). Admins and full team members only; read with the
 * server's key after that check, so the numbers cover every interviewer's sessions.
 */
import { getCurrentProfile } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/oneone/sync";
import { oneOneResults, stageKind, type ResultColumn, type ResultSession, type StageKind } from "@/lib/analytics/oneone-results";

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function getOneOneResults(input: { from: string; to: string; role: "HOS" | "ZBM" | null }): Promise<
  { ok: true; columns: ResultColumn[]; total: ResultColumn } | { ok: false; error: string }
> {
  const me = await getCurrentProfile();
  if (!me || !(me.is_admin || me.access === "full")) return { ok: false, error: "Only admins and full team members see 1:1 results." };
  if (!DAY.test(input.from) || !DAY.test(input.to) || input.from > input.to) return { ok: false, error: "Choose a date range." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };

  // The range in IST, both days included.
  const from = `${input.from}T00:00:00+05:30`;
  const to = new Date(Date.parse(`${input.to}T00:00:00+05:30`) + 86_400_000).toISOString();
  const sessions: ResultSession[] = [];
  for (let offset = 0; offset < 50_000; offset += 1000) {
    let q = db
      .from("one_one_sessions")
      .select("candidate_id, interviewer_id, start_at, outcome")
      .eq("canceled", false)
      .gte("start_at", from)
      .lt("start_at", to)
      .order("start_at")
      .range(offset, offset + 999);
    if (input.role) q = q.eq("role", input.role);
    const { data, error } = await q;
    if (error) return { ok: false, error: error.message };
    sessions.push(...((data ?? []) as ResultSession[]));
    if (!data || data.length < 1000) break;
  }

  const [{ data: stages }, { data: ivs }] = await Promise.all([
    db.from("stages").select("id, name, position"),
    db.from("interviewers").select("id, name, color").order("name"),
  ]);
  const loiPos = (stages ?? []).filter((s) => /^loi sent/i.test(s.name as string)).map((s) => s.position as number)[0] ?? null;
  const kindOfStage = new Map<number, StageKind>((stages ?? []).map((s) => [s.id as number, stageKind(s.name as string, s.position as number, loiPos)]));

  const ids = [...new Set(sessions.map((s) => s.candidate_id))];
  const kinds = new Map<string, StageKind>();
  for (let i = 0; i < ids.length; i += 300) {
    const { data, error } = await db.from("candidates").select("id, stage_id").in("id", ids.slice(i, i + 300));
    if (error) return { ok: false, error: error.message };
    for (const c of data ?? []) kinds.set(c.id as string, kindOfStage.get(c.stage_id as number) ?? "other");
  }

  const r = oneOneResults(sessions, (id) => kinds.get(id) ?? "other", (ivs ?? []) as { id: number; name: string; color: string }[]);
  return { ok: true, ...r };
}
