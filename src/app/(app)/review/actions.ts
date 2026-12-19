"use server";

/**
 * Review tab (release "Sunflower"): what the tracker wasn't sure about, settled by an admin.
 * Writes use the server's service key, only after checking the person is an admin; deletes run as the
 * admin (delete_candidates logs who did it).
 */
import { revalidatePath } from "next/cache";
import { createClient, getCurrentProfile } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/oneone/sync";
import { loadTestSettings } from "@/lib/test-results/apply";
import type { ReviewDraft } from "@/lib/oneone/identify";

type Fail = { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function admin() {
  const me = await getCurrentProfile();
  return me?.is_admin ? me : null;
}

type Item = { id: number; key: string; kind: string; status: string; details: ReviewDraft["details"]; candidate_ids: string[] };

async function loadItem(id: number): Promise<{ db: NonNullable<ReturnType<typeof serviceClient>>; item: Item } | Fail> {
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const { data, error } = await db.from("review_items").select("id, key, kind, status, details, candidate_ids").eq("id", id).maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "This item is gone." };
  return { db, item: data as Item };
}

/**
 * same        : the test row is this candidate → their mobile (and email) is kept as alternate, and if
 *               they're in the other role they move to the test's role. The next sync moves and books them.
 * switch_role : the candidate (found by mobile/email in the other role) moves to the test's role.
 * new         : a different person → added as a new candidate on the next sync.
 * dismissed   : leave it; nothing is added.
 */
export async function settleReview(input: { id: number; decision: "same" | "switch_role" | "new" | "dismissed"; candidateId?: string }): Promise<{ ok: true } | Fail> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only admins can do this." };
  if (!Number.isInteger(input.id)) return { ok: false, error: "Invalid item." };
  const got = await loadItem(input.id);
  if (!("item" in got)) return got;
  const { db, item } = got;
  const testRole = item.details.testRole;
  const row = item.details.row;

  if (input.decision === "same" || input.decision === "switch_role") {
    const cid = input.candidateId ?? "";
    if (!UUID.test(cid) || !item.candidate_ids.includes(cid)) return { ok: false, error: "Pick one of the candidates shown." };
    const { data: c, error } = await db.from("candidates").select("id, role, primary_phone, email_norm").eq("id", cid).maybeSingle();
    if (error || !c) return { ok: false, error: error?.message ?? "Candidate not found." };
    const patch: Record<string, string> = {};
    if (c.role !== testRole) patch.role = testRole;
    if (input.decision === "same") {
      if (c.primary_phone !== row.phone) patch.alternate_phone = row.phone;
      if (row.email && c.email_norm !== row.email) patch.alternate_email = row.email;
    }
    if (Object.keys(patch).length) {
      const up = await db.from("candidates").update(patch).eq("id", cid);
      if (up.error) return { ok: false, error: up.error.message };
    }
    // Their test result applies now (the next sync books the 1:1 if they qualify).
    const ts = await loadTestSettings(db);
    const start = new Set([ts.shortlistedStageId, ts.inProgress?.id, ts.notStarted?.id]);
    const to = row.status === "submitted" ? ts.targetStageId : row.status === "in_progress" ? ts.inProgress?.id : ts.notStarted?.id;
    const { data: now } = await db.from("candidates").select("stage_id").eq("id", cid).maybeSingle();
    const pos = (id: number | null | undefined) => ts.stages.find((x) => x.id === id)?.position ?? -1;
    if (to && now && start.has(now.stage_id) && pos(to) > pos(now.stage_id)) await db.rpc("move_candidates", { p_ids: [cid], p_stage_id: to, p_interviewer_id: null });
  }

  const { error } = await db
    .from("review_items")
    .update({
      status: input.decision === "dismissed" ? "dismissed" : "done",
      decision: input.decision === "dismissed" ? null : input.decision,
      resolved_at: new Date().toISOString(),
      resolved_by: me.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.id);
  if (error) return { ok: false, error: error.message };
  await db.from("activity_log").insert({
    user_id: me.id,
    action: "settings_change",
    details: { table: "review", summary: `Review: ${row.name ?? row.phone} → ${input.decision}`, key: item.key },
  });
  revalidatePath("/review");
  return { ok: true };
}

/** Puts a settled item back on the list. */
export async function reopenReview(input: { id: number }): Promise<{ ok: true } | Fail> {
  if (!(await admin())) return { ok: false, error: "Only admins can do this." };
  const got = await loadItem(input.id);
  if (!("item" in got)) return got;
  const { error } = await got.db.from("review_items").update({ status: "open", decision: null, resolved_at: null, resolved_by: null }).eq("id", input.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath("/review");
  return { ok: true };
}

/** Same mobile/email on two records: delete the extra one (runs as the admin, logged). */
export async function deleteDuplicate(input: { id: string }): Promise<{ ok: true } | Fail> {
  if (!(await admin())) return { ok: false, error: "Only admins can do this." };
  if (!UUID.test(input.id ?? "")) return { ok: false, error: "Invalid candidate." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_candidates", { p_ids: [input.id], p_erase_names: false });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/review");
  return { ok: true };
}

/** "Not the same person": the pair isn't shown again. */
export async function notDuplicate(input: { matchOn: string; value: string; ids: string[] }): Promise<{ ok: true } | Fail> {
  const me = await admin();
  if (!me) return { ok: false, error: "Only admins can do this." };
  const db = serviceClient();
  if (!db) return { ok: false, error: "SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." };
  const ids = (input.ids ?? []).filter((x) => UUID.test(x));
  const { error } = await db.from("review_items").upsert(
    {
      key: `dup:${input.matchOn}:${input.value}`,
      kind: "duplicate",
      status: "dismissed",
      title: `Same ${input.matchOn}: not a duplicate`,
      details: { matchOn: input.matchOn, value: input.value },
      candidate_ids: ids,
      resolved_at: new Date().toISOString(),
      resolved_by: me.id,
    },
    { onConflict: "key" },
  );
  if (error) return { ok: false, error: error.message };
  revalidatePath("/review");
  return { ok: true };
}
