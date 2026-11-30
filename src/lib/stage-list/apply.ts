/** Saves a stage-list upload: moves people, then records it in Upload History and the Activity Log. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ListFile, Pair } from "@/lib/interview-list/parse";
import type { StagePlan } from "./plan";

const CHUNK = 1000;

export async function applyStageList(
  supabase: SupabaseClient,
  args: { fileName: string; fileSize: number; file: ListFile; plan: StagePlan; target: { id: number; name: string }; includeLater: boolean; includeSimilar: boolean; role?: string | null },
): Promise<{ uploadId: string; moved: number }> {
  const { plan, file, target } = args;
  const pairs = [...plan.toMove, ...(args.includeLater ? plan.later : [])];
  const { data: upload, error } = await supabase
    .from("uploads")
    .insert({
      kind: "stage_list",
      file_name: args.fileName,
      file_size_bytes: args.fileSize,
      status: "processing",
      total_rows: file.rows.length + file.errors.length + file.duplicatesInFile,
      error_count: file.errors.length,
      errors: file.errors.map((e) => ({ row: e.rowNumber, name: e.name, message: e.message })),
    })
    .select("id")
    .single();
  if (error || !upload) throw new Error(`Couldn't start the upload: ${error?.message ?? "unknown error"}. Nothing was changed.`);

  let moved = 0;
  let failed: string | null = null;
  try {
    const ids = [...new Set(pairs.map((p) => p.candidate.id))];
    for (let i = 0; i < ids.length; i += CHUNK) {
      const { data, error } = await supabase.rpc("move_candidates", { p_ids: ids.slice(i, i + CHUNK), p_stage_id: target.id, p_interviewer_id: null });
      if (error) throw new Error(`Moving stopped after ${moved}: ${error.message}`);
      moved += (data as { changed: number }).changed;
    }
  } catch (e) {
    failed = e instanceof Error ? e.message : String(e);
  }

  const person = (p: Pair) => ({
    id: p.candidate.id, name: p.candidate.name, file_name: p.row.name, matched_by: p.matchedBy, role: p.candidate.role,
    phone: p.row.phone ?? p.candidate.primary_phone, stage: p.candidate.stage_name,
  });
  const notChanged = plan.notFound.length + plan.ambiguous.length + (args.includeSimilar ? 0 : plan.similar.length) + (args.includeLater ? 0 : plan.later.length);
  await supabase
    .from("uploads")
    .update({
      status: failed ? "failed" : "completed",
      failure_message: failed,
      zbm_rows: pairs.filter((p) => p.candidate.role === "ZBM").length,
      hos_rows: pairs.filter((p) => p.candidate.role === "HOS").length,
      new_added: moved,
      duplicates_skipped: plan.already.length,
      unassigned_count: notChanged,
      summary: {
        stage: target.name,
        role: args.role ?? null,
        include_later: args.includeLater,
        include_similar: args.includeSimilar,
        moved: plan.toMove.map(person),
        later: plan.later.map(person),
        already: plan.already.map(person),
        similar: plan.similar.map(person),
        ambiguous: plan.ambiguous.map((a) => ({ name: a.row.name, phone: a.row.phone, existing: a.matches.map((m) => ({ id: m.id, phone: m.primary_phone, stage: `${m.role} · ${m.stage_name}` })) })),
        not_found: plan.notFound.map((r) => ({ row: r.rowNumber, name: r.name, phone: r.phone, email: r.email })),
        duplicates_in_file: file.duplicatesInFile,
      },
    })
    .eq("id", upload.id);
  await supabase.from("activity_log").insert({
    action: "upload",
    upload_id: upload.id,
    details: { kind: "stage_list", file_name: args.fileName, stage: target.name, moved, already: plan.already.length, not_changed: notChanged, failed },
  });
  if (failed) throw new Error(`${failed}. What was done so far is saved in Upload History; upload the same file again to finish.`);
  return { uploadId: upload.id, moved };
}
