/** Loads every candidate the user may see (slim columns) for the Global search, 1,000 at a time. */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { IndexedCandidate } from "./match";

const PAGE = 1000;

export async function loadSearchIndex(supabase: SupabaseClient): Promise<IndexedCandidate[]> {
  const [stages, interviewers, count] = await Promise.all([
    supabase.from("stages").select("id, name"),
    supabase.from("interviewers").select("id, name"),
    supabase.from("candidates").select("id", { count: "exact", head: true }),
  ]);
  if (stages.error) throw new Error(stages.error.message);
  if (interviewers.error) throw new Error(interviewers.error.message);
  if (count.error) throw new Error(count.error.message);
  const stageName = new Map((stages.data ?? []).map((s) => [s.id as number, s.name as string]));
  const ivName = new Map((interviewers.data ?? []).map((i) => [i.id as number, i.name as string]));
  const total = count.count ?? 0;

  const pages = await Promise.all(
    Array.from({ length: Math.ceil(total / PAGE) || 1 }, (_, i) =>
      supabase
        .from("candidates")
        .select("id, role, name, name_norm, primary_phone, email_norm, current_location, stage_id, interviewer_id")
        .order("id")
        .range(i * PAGE, i * PAGE + PAGE - 1),
    ),
  );
  const out: IndexedCandidate[] = [];
  for (const p of pages) {
    if (p.error) throw new Error(p.error.message);
    for (const r of p.data ?? []) {
      out.push({
        id: r.id,
        role: r.role,
        name: r.name,
        name_norm: r.name_norm,
        primary_phone: r.primary_phone,
        email_norm: r.email_norm,
        current_location: r.current_location,
        stage_id: r.stage_id,
        stage_name: stageName.get(r.stage_id) ?? "—",
        interviewer_name: r.interviewer_id ? ivName.get(r.interviewer_id) ?? null : null,
      });
    }
  }
  return [...new Map(out.map((c) => [c.id, c])).values()];
}
