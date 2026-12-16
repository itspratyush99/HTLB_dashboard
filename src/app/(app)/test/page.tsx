import { createClient, requireFullMember } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { TestView, type TestSnapshot } from "@/components/test/test-view";

export const metadata = { title: "Test" };
export const dynamic = "force-dynamic";

const ROLES = ["ZBM", "HOS"] as const;

/** Test tab: the latest assessment file for each test, as counted on the website, plus the tracker's test stages. */
export default async function TestPage() {
  await requireFullMember();
  const supabase = await createClient();

  const [latest, stages, settings, live] = await Promise.all([
    Promise.all(
      ROLES.map((role) =>
        supabase
          .from("uploads")
          .select("id, uploaded_at, file_name, summary")
          .eq("kind", "test_results")
          .eq("status", "completed")
          .eq("test_role", role)
          .order("uploaded_at", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ),
    ),
    supabase.from("stages").select("id, name, position").order("position"),
    supabase.from("app_settings").select("key, value").in("key", ["test_cleared_stage_id", "test_in_progress_stage_id", "test_not_started_stage_id"]),
    // The portal's sheet, refreshed by the 2-hourly sync (0021_test_snapshot.sql; empty before it's run).
    supabase.from("test_snapshots").select("role, taken_at, source, counts, people"),
  ]);

  const setting = (k: string) => Number(settings.data?.find((x) => x.key === k)?.value);
  const stageList = stages.data ?? [];
  const testStages = [
    { key: "not_started", stage: stageList.find((s) => s.id === setting("test_not_started_stage_id")) ?? stageList.find((s) => s.name === "Test Not Started") },
    { key: "in_progress", stage: stageList.find((s) => s.id === setting("test_in_progress_stage_id")) ?? stageList.find((s) => s.name === "Test In Progress") },
    { key: "cleared", stage: stageList.find((s) => s.id === setting("test_cleared_stage_id")) },
  ].filter((x): x is { key: string; stage: { id: number; name: string; position: number } } => !!x.stage);

  // How many are in each test stage in the tracker right now (per role).
  const stageCounts = await Promise.all(
    ROLES.flatMap((role) =>
      testStages.map(async (t) => {
        const { count } = await supabase.from("candidates").select("id", { count: "exact", head: true }).eq("role", role).eq("stage_id", t.stage.id);
        return { role, key: t.key, name: t.stage.name, count: count ?? 0 };
      }),
    ),
  );

  const snapshots = Object.fromEntries(
    ROLES.map((role, i) => {
      const u = latest[i].data as { id: string; uploaded_at: string; file_name: string; summary: Record<string, unknown> } | null;
      const snap: TestSnapshot | null = u
        ? {
            uploadId: u.id,
            uploadedAt: u.uploaded_at,
            fileName: u.file_name,
            counts: (u.summary.test_counts as TestSnapshot["counts"]) ?? null,
            people: (u.summary.test_people as TestSnapshot["people"]) ?? [],
          }
        : null;
      // Whichever is newer: the sheet sync or the last uploaded file.
      const sheet = (live.data ?? []).find((x) => x.role === role) as { taken_at: string; counts: TestSnapshot["counts"]; people: TestSnapshot["people"] } | undefined;
      if (sheet && (!snap || Date.parse(sheet.taken_at) > Date.parse(snap.uploadedAt))) {
        return [role, { uploadId: null, uploadedAt: sheet.taken_at, fileName: "Google Sheet", counts: sheet.counts, people: sheet.people ?? [] } satisfies TestSnapshot];
      }
      return [role, snap];
    }),
  ) as Record<(typeof ROLES)[number], TestSnapshot | null>;

  return (
    <>
      <PageHeader
        title="Test"
        description="The assessment: how many submitted, are in progress or haven't started. Updated from the portal's sheet every 2 hours (or from a test file you upload, if newer)."
      />
      <TestView snapshots={snapshots} stageCounts={stageCounts} />
    </>
  );
}
