"use server";

/**
 * Mark many past 1:1s at once (Selected / Rejected / No-show). The result is saved on each session;
 * the candidate only moves stage when they are still in 1:1 Aligned and this is their latest 1:1, so
 * marking an old session never pulls someone back (e.g. from LOI Sent to Selected).
 * Admins and team members: every session. Interviewer logins: their own.
 */
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { sessionScope } from "@/lib/analytics/scope";
import { stageKind } from "@/lib/analytics/oneone-results";
import { inChunks } from "@/lib/analytics/session-stats";
import { serviceClient } from "@/lib/oneone/sync";

type Outcome = "selected" | "rejected" | "no_show";
type Fail = { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Unmarked {
  id: string;
  candidate_id: string;
  name: string;
  role: string | null;
  interviewer_id: number | null;
  start_at: string;
  stage: string;
  stageColor: string;
  suggest: Outcome | null; // from where the person is now
  hasLater: boolean; // they had another 1:1 after this one
}

/** Past 1:1s nobody marked yet (newest first). */
export async function listUnmarked(): Promise<{ ok: true; items: Unmarked[]; interviewers: { id: number; name: string }[] } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  let q = db
    .from("one_one_sessions")
    .select("id, candidate_id, candidate_name, role, interviewer_id, start_at")
    .eq("canceled", false)
    .is("outcome", null)
    .lt("start_at", new Date(Date.now() - 15 * 60_000).toISOString())
    .order("start_at", { ascending: false })
    .limit(2000);
  if (sc.only !== null) q = q.eq("interviewer_id", sc.only);
  const { data: rows, error } = await q;
  if (error) return { ok: false, error: error.message };
  const sess = (rows ?? []) as { id: string; candidate_id: string; candidate_name: string; role: string | null; interviewer_id: number | null; start_at: string }[];

  const [{ data: stages }, { data: ivs }] = await Promise.all([db.from("stages").select("id, name, position, color"), db.from("interviewers").select("id, name").order("name")]);
  const loiPos = (stages ?? []).filter((s) => /^loi sent/i.test(s.name as string)).map((s) => s.position as number)[0] ?? null;
  const stageById = new Map((stages ?? []).map((s) => [s.id as number, s as { id: number; name: string; position: number; color: string }]));
  const ids = [...new Set(sess.map((s) => s.candidate_id))];
  const [cands, later] = await Promise.all([
    inChunks<{ id: string; name: string; stage_id: number }>(ids, (c) => db.from("candidates").select("id, name, stage_id").in("id", c)),
    inChunks<{ candidate_id: string; start_at: string }>(ids, (c) => db.from("one_one_sessions").select("candidate_id, start_at").eq("canceled", false).in("candidate_id", c)),
  ]);
  const cand = new Map(cands.map((c) => [c.id, c]));
  const latest = new Map<string, string>();
  for (const l of later) if (!latest.has(l.candidate_id) || l.start_at > latest.get(l.candidate_id)!) latest.set(l.candidate_id, l.start_at);

  const items: Unmarked[] = sess.map((s) => {
    const c = cand.get(s.candidate_id);
    const st = c ? stageById.get(c.stage_id) : undefined;
    const kind = st ? stageKind(st.name, st.position, loiPos) : "other";
    const hasLater = (latest.get(s.candidate_id) ?? "") > s.start_at;
    const suggest: Outcome | null = kind === "loi" || kind === "attended" ? "selected" : kind === "rejected" ? "rejected" : kind === "no_show" ? "no_show" : hasLater ? "no_show" : null;
    return {
      id: s.id,
      candidate_id: s.candidate_id,
      name: c?.name ?? s.candidate_name,
      role: s.role,
      interviewer_id: s.interviewer_id,
      start_at: s.start_at,
      stage: st?.name ?? "",
      stageColor: st?.color ?? "#94a3b8",
      suggest,
      hasLater,
    };
  });
  return { ok: true, items, interviewers: (ivs ?? []) as { id: number; name: string }[] };
}

/** Save results; moves the candidate only when it is safe (see top). */
export async function markSessions(input: { items: { id: string; outcome: Outcome }[] }): Promise<{ ok: true; saved: number; moved: number; failed: { id: string; error: string }[] } | Fail> {
  const sc = await sessionScope();
  if ("error" in sc) return { ok: false, error: sc.error };
  const items = (input.items ?? []).filter((i) => UUID.test(i.id) && ["selected", "rejected", "no_show"].includes(i.outcome)).slice(0, 500);
  if (!items.length) return { ok: false, error: "Pick a result for at least one session." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const supabase = await createClient();

  const { data: alignedRow } = await db.from("app_settings").select("value").eq("key", "oneone_aligned_stage_id").maybeSingle();
  const alignedStage = alignedRow ? Number(alignedRow.value) : null;
  const ids = items.map((i) => i.id);
  const sess = await inChunks<{ id: string; candidate_id: string; interviewer_id: number | null; start_at: string; outcome: string | null; canceled: boolean }>(ids, (c) =>
    db.from("one_one_sessions").select("id, candidate_id, interviewer_id, start_at, outcome, canceled").in("id", c),
  );
  const byId = new Map(sess.map((s) => [s.id, s]));
  const cids = [...new Set(sess.map((s) => s.candidate_id))];
  const [cands, all] = await Promise.all([
    inChunks<{ id: string; stage_id: number }>(cids, (c) => db.from("candidates").select("id, stage_id").in("id", c)),
    inChunks<{ candidate_id: string; start_at: string }>(cids, (c) => db.from("one_one_sessions").select("candidate_id, start_at").eq("canceled", false).in("candidate_id", c)),
  ]);
  const stageOf = new Map(cands.map((c) => [c.id, c.stage_id]));
  const latest = new Map<string, string>();
  for (const l of all) if (!latest.has(l.candidate_id) || l.start_at > latest.get(l.candidate_id)!) latest.set(l.candidate_id, l.start_at);

  let saved = 0;
  let moved = 0;
  const failed: { id: string; error: string }[] = [];
  const now = new Date().toISOString();
  for (const it of items) {
    const s = byId.get(it.id);
    if (!s || s.canceled) {
      failed.push({ id: it.id, error: "Session not found." });
      continue;
    }
    if (sc.only !== null && s.interviewer_id !== sc.only) {
      failed.push({ id: it.id, error: "Not your session." });
      continue;
    }
    const safeToMove = alignedStage !== null && stageOf.get(s.candidate_id) === alignedStage && latest.get(s.candidate_id) === s.start_at;
    if (safeToMove) {
      // Same as pressing the button on the 1:1 tab (moves the candidate, logged as this person).
      const { error } = await supabase.rpc("set_one_one_outcome", { p_session: s.id, p_outcome: it.outcome });
      if (error) failed.push({ id: s.id, error: error.message });
      else {
        saved++;
        moved++;
      }
    } else {
      const { error } = await db.from("one_one_sessions").update({ outcome: it.outcome, outcome_by: sc.userId, outcome_at: now, updated_at: now }).eq("id", s.id);
      if (error) failed.push({ id: s.id, error: error.message });
      else saved++;
    }
  }
  revalidatePath("/one-one");
  revalidatePath("/sessions");
  return { ok: true, saved, moved, failed };
}
