import { createClient, getCurrentProfile, toViewer } from "@/lib/supabase/server";
import type { Interviewer, Stage } from "@/lib/candidates/types";
import { PageHeader } from "@/components/page-header";
import { OneOneView, type AutoBookHost, type OneOneSession, type OneOneNumbers, type OneOneRun } from "@/components/oneone/oneone-view";
import { readOneOne } from "@/lib/oneone/settings";
import { HOURS_KEY, readHours } from "@/lib/oneone/hours";
import { dayScheduleKeySet } from "@/lib/oneone/dayschedule";
import { sheetUrlSet } from "@/lib/oneone/sheet";
import { serviceClient } from "@/lib/oneone/sync";

export const metadata = { title: "1:1 Aligned" };
export const dynamic = "force-dynamic";
// Sync now, Rebook and the Day.Schedule import call outside services.
export const maxDuration = 60;

/**
 * 1:1 Aligned tab: each interviewer's sessions by day (time, name, Zoom link) with Selected / Rejected /
 * No-show buttons. Interviewer logins see only theirs; team members pick whose (default: their own).
 */
export default async function OneOnePage({ searchParams }: { searchParams: Promise<{ who?: string }> }) {
  const { who } = await searchParams;
  const supabase = await createClient();
  const profile = await getCurrentProfile();
  const viewer = toViewer(profile);

  const [mine, stages, interviewers, settings, hoursRow] = await Promise.all([
    supabase.rpc("my_one_one_interviewer"),
    supabase.from("stages").select("id, name, color, position, requires_interviewer").order("position"),
    supabase.from("interviewers").select("id, name, color, is_active").order("name"),
    supabase.from("app_settings").select("value").eq("key", "oneone").maybeSingle(),
    supabase.from("app_settings").select("value").eq("key", HOURS_KEY).maybeSingle(),
  ]);
  const hours = readHours(hoursRow.data?.value, (interviewers.data ?? []) as { id: number; name: string }[]);
  const setupMissing = !!mine.error;
  const myInterviewer = (mine.data as number | null) ?? null;

  // Whose sessions: interviewer logins only ever see their own (the database enforces it too).
  let filter: number | "all" | null;
  if (viewer.interviewerOnly) filter = myInterviewer;
  else if (who === "all") filter = "all";
  else if (who && /^\d+$/.test(who)) filter = Number(who);
  else filter = myInterviewer ?? "all";

  const since = new Date(Date.now() - 14 * 86_400_000).toISOString();
  let sessions: OneOneSession[] = [];
  if (!setupMissing) {
    const base = "id, candidate_id, role, candidate_name, phone, interviewer_id, start_at, end_at, join_url, outcome, outcome_at, whatsapp_status, whatsapp_error, source, test_percentage, rebook_of";
    const run = (cols: string) => {
      let q = supabase.from("one_one_sessions").select(cols).eq("canceled", false).gte("start_at", since).order("start_at").limit(1500);
      if (typeof filter === "number") q = q.eq("interviewer_id", filter);
      return q;
    };
    // reschedule_count / whatsapp_kind come with 0023_reschedule.sql.
    // reschedule_count / whatsapp_kind come with 0023, reminder_* with 0024.
    let r = await run(`${base}, reschedule_count, whatsapp_kind, reminder_status, reminder_sent_at, reminder_error`);
    if (r.error) r = await run(`${base}, reschedule_count, whatsapp_kind`);
    if (r.error) r = await run(base);
    sessions = ((r.data ?? []) as unknown) as OneOneSession[];

    // A no-show that was rebooked is replaced by its new session: hide the old one from the day list.
    // (Read with the service key: the new session may be another interviewer's.)
    const db = serviceClient();
    const ids = sessions.filter((x) => x.outcome === "no_show").map((x) => x.id);
    if (db && ids.length) {
      const replaced = new Set<string>();
      for (let i = 0; i < ids.length; i += 200) {
        const { data } = await db.from("one_one_sessions").select("rebook_of").in("rebook_of", ids.slice(i, i + 200)).eq("canceled", false);
        for (const x of data ?? []) replaced.add(x.rebook_of as string);
      }
      sessions = sessions.filter((x) => !replaced.has(x.id));
    }
  }

  // Earlier sessions without a button pressed: only nag for people still at 1:1 Aligned or before
  // (someone already moved on, e.g. sessions brought in from Day.Schedule's history, is done).
  const stageList = (stages.data ?? []) as Stage[];
  const alignedPos = stageList.find((x) => x.name === "1:1 Aligned")?.position ?? Infinity;
  const pastOpen = [...new Set(sessions.filter((x) => !x.outcome && Date.parse(x.start_at) < Date.now()).map((x) => x.candidate_id))];
  const movedOn: string[] = [];
  for (let i = 0; i < pastOpen.length; i += 200) {
    const { data } = await supabase.from("candidates").select("id, stage_id").in("id", pastOpen.slice(i, i + 200));
    for (const c of data ?? []) {
      const pos = stageList.find((x) => x.id === c.stage_id)?.position ?? 0;
      if (pos > alignedPos) movedOn.push(c.id as string);
    }
  }

  let numbers: OneOneNumbers | null = null;
  let runs: OneOneRun[] = [];
  let autoBook: AutoBookHost[] | null = null;
  if (viewer.isAdmin && !setupMissing) {
    const [n, r, h] = await Promise.all([
      supabase.rpc("one_one_numbers", { p_from: null, p_to: null }),
      supabase.from("one_one_runs").select("id, started_at, finished_at, trigger, summary").order("started_at", { ascending: false }).limit(8),
      supabase.from("interviewers").select("id, name, color, is_active, dayschedule_user_id, auto_book").order("name"),
    ]);
    numbers = (n.data as OneOneNumbers | null) ?? null;
    runs = (r.data ?? []) as OneOneRun[];
    // Whose Zoom is attached (ids only; read with the server's key, the table isn't readable by logins).
    const zdb = serviceClient();
    const z = zdb ? await zdb.from("zoom_connections").select("interviewer_id") : null;
    const zoomIds = new Set((z?.data ?? []).map((x) => Number(x.interviewer_id)));
    autoBook = ((h.data ?? []) as AutoBookHost[]).filter((x) => x.is_active || x.auto_book).map((x) => ({ ...x, zoom: zoomIds.has(x.id) }));
  } else if (!viewer.interviewerOnly && !setupMissing) {
    const r = await supabase.from("one_one_runs").select("id, started_at, finished_at, trigger, summary").order("started_at", { ascending: false }).limit(1);
    runs = (r.data ?? []) as OneOneRun[];
  }

  const s = readOneOne(settings.data?.value);
  return (
    <>
      <PageHeader
        title="1:1 Aligned"
        description="Booked 1:1 sessions by day (IST), kept in step with Day.Schedule. Mark each one Selected, Rejected or No-show, or Reschedule it to another time."
      />
      <OneOneView
        sessions={sessions}
        stages={stageList}
        movedOn={movedOn}
        hours={hours}
        interviewers={(interviewers.data ?? []) as Interviewer[]}
        viewer={viewer}
        filter={filter}
        myInterviewer={myInterviewer}
        setupMissing={setupMissing}
        numbers={numbers}
        runs={runs}
        autoBook={autoBook}
        status={{
          bookingOn: s.bookingOn,
          whatsappOn: s.whatsappOn,
          dayScheduleKey: dayScheduleKeySet(),
          sheetUrl: sheetUrlSet(),
          serviceKey: !!process.env.SUPABASE_SERVICE_ROLE_KEY?.trim(),
        }}
      />
    </>
  );
}
