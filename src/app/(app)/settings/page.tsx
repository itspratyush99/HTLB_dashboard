import { createClient, getCurrentProfile, requireFullMember } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { SettingsView, type SettingsData } from "@/components/settings/settings-view";
import { readShortlistRules } from "@/lib/naukri/shortlist";
import { readEmailSettings } from "@/lib/mail/assessment";
import { aiSensyKeySet } from "@/lib/whatsapp/aisensy";
import { CAMPAIGNS_KEY, readCampaigns } from "@/lib/whatsapp/campaigns";
import { readOneOne } from "@/lib/oneone/settings";
import { dayScheduleKeySet } from "@/lib/oneone/dayschedule";
import { sheetUrlSet } from "@/lib/oneone/sheet";

export const metadata = { title: "Settings" };
export const dynamic = "force-dynamic";
// Sync now, Rebook and the Day.Schedule import call outside services.
export const maxDuration = 60;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  await requireFullMember(); // interviewers can't open this page
  const supabase = await createClient();
  const [me, stages, interviewers, keywords, settings, team, stageCounts, tags] = await Promise.all([
    getCurrentProfile(),
    supabase.from("stages").select("id, name, color, position, is_default, requires_interviewer").order("position"),
    supabase.from("interviewers").select("id, name, color, is_active").order("name"),
    supabase.from("role_keywords").select("id, role, keyword, whole_word").order("role").order("keyword"),
    supabase.from("app_settings").select("key, value"),
    // can_send_email arrives with 0016_mail.sql; before that, load the team without it.
    supabase
      .from("profiles")
      .select("id, email, full_name, is_admin, is_active, created_at, access, interviewer_id, can_send_email")
      .order("created_at")
      .then((r) => (r.error ? supabase.from("profiles").select("id, email, full_name, is_admin, is_active, created_at, access, interviewer_id").order("created_at") : r)),
    supabase.rpc("dashboard_stats"),
    supabase.from("shortlist_tags").select("id, name, color, position").order("position"),
  ]);

  // Candidates per stage (both roles), from the dashboard function.
  const perStage: Record<number, number> = {};
  const perTag: Record<number, number> = {};
  for (const role of Object.values((stageCounts.data ?? {}) as Record<string, { stages: { id: number; count: number }[]; shortlist_tags?: { id: number; count: number }[] }>)) {
    for (const s of role.stages) perStage[s.id] = (perStage[s.id] ?? 0) + s.count;
    for (const t of role.shortlist_tags ?? []) perTag[t.id] = (perTag[t.id] ?? 0) + t.count;
  }
  // Candidates currently tagged with each interviewer (count-only queries; no rows downloaded).
  const perInterviewer: Record<number, number> = {};
  await Promise.all(
    (interviewers.data ?? []).map(async (i) => {
      const { count } = await supabase.from("candidates").select("id", { count: "exact", head: true }).eq("interviewer_id", i.id);
      perInterviewer[i.id] = count ?? 0;
    }),
  );

  // Settings → 1:1 (admins): interviewers with their Day.Schedule host, once 0020_one_one.sql has run.
  const hosts = me?.is_admin ? await supabase.from("interviewers").select("id, name, is_active, dayschedule_user_id, profile_id, auto_book").order("name") : null;
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "htlb-dashboard.vercel.app";

  const setting = (key: string, fallback: number) => Number(settings.data?.find((s) => s.key === key)?.value ?? fallback);

  const data: SettingsData = {
    me: me ? { id: me.id, is_admin: me.is_admin } : { id: "", is_admin: false },
    stages: (stages.data ?? []).map((s) => ({ ...s, candidates: perStage[s.id] ?? 0 })),
    interviewers: (interviewers.data ?? []).map((i) => ({ ...i, candidates: perInterviewer[i.id] ?? 0 })),
    keywords: keywords.data ?? [],
    thresholds: { maxDays: setting("lag_max_days_in_stage", 3), minConversion: setting("lag_min_conversion_pct", 30) },
    team: ((team.data ?? []) as (Omit<SettingsData["team"][number], "can_send_email"> & { can_send_email?: boolean | null })[]).map((p) => ({
      ...p,
      access: p.access ?? "full",
      interviewer_id: p.interviewer_id ?? null,
      can_send_email: p.can_send_email ?? null, // null = 0016_mail.sql not run yet
    })),
    canCreateUsers: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
    tags: (tags.data ?? []).map((t) => ({ ...t, candidates: perTag[t.id] ?? 0 })),
    testStageId: Number(settings.data?.find((s) => s.key === "test_cleared_stage_id")?.value) || null,
    mailStageId: Number(settings.data?.find((s) => s.key === "mail_stage_id")?.value) || null,
    emailSettings: settings.data?.some((s) => s.key === "email_settings") ? readEmailSettings(settings.data.find((s) => s.key === "email_settings")?.value) : null,
    shortlistRules: readShortlistRules(settings.data?.find((s) => s.key === "shortlist_rules")?.value),
    whatsapp: {
      campaigns: readCampaigns(settings.data?.find((s) => s.key === CAMPAIGNS_KEY)?.value),
      keySet: aiSensyKeySet(),
      secretSet: Boolean(process.env.AISENSY_WEBHOOK_SECRET?.trim()),
      serviceKeySet: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
      webhookUrl: `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || "htlb-dashboard.vercel.app"}/api/aisensy/webhook`,
    },
    oneone: hosts
      ? {
          settings: readOneOne(settings.data?.find((s) => s.key === "oneone")?.value),
          ready: !hosts.error && !!settings.data?.some((s) => s.key === "oneone"),
          hosts: (hosts.data ?? []) as NonNullable<SettingsData["oneone"]>["hosts"],
          team: ((team.data ?? []) as { id: string; full_name: string; is_active: boolean }[]).filter((p) => p.is_active).map((p) => ({ id: p.id, full_name: p.full_name })),
          env: {
            dayschedule: dayScheduleKeySet(),
            aisensy: aiSensyKeySet(),
            service: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
            secret: (process.env.ONEONE_SYNC_SECRET?.trim().length ?? 0) >= 24,
            sheetUrl: sheetUrlSet(),
          },
          syncUrl: `https://${host}/api/oneone/sync`,
        }
      : null,
  };

  return (
    <>
      <PageHeader title="Settings" description="Stages, interviewers, role detection, bottleneck limits and team users. Every change is saved in the Activity Log." />
      <SettingsView data={data} initialTab={tab} />
    </>
  );
}
