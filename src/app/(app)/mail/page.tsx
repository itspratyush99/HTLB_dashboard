import Link from "next/link";
import { createClient, requireMailSender } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { AssessmentList, type AssessmentRow } from "@/components/mail/assessment-list";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { readEmailSettings } from "@/lib/mail/assessment";
import { DEFAULT_SENDER_TITLE } from "@/lib/mail/config";
import { MailList, type MailRow } from "@/components/mail/mail-list";
import { MailServiceCheck } from "@/components/mail/mail-service-check";

export const metadata = { title: "Mail" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TABS = [
  { id: "loi", label: "Welcome + LOI" },
  { id: "assessment", label: "JD & Assessment" },
  { id: "offer", label: "Offer letter" },
];

function Tabs({ active }: { active: string }) {
  return (
    <nav aria-label="Email type" className="mb-3 flex flex-wrap gap-2">
      {TABS.map((t) => (
        <Button key={t.id} size="sm" variant={t.id === active ? "default" : "outline"} asChild>
          <Link href={`/mail?tab=${t.id}`} aria-current={t.id === active ? "page" : undefined}>{t.label}</Link>
        </Button>
      ))}
    </nav>
  );
}

/** Tick people and send in one go, or open one to preview and send a test. */
async function AssessmentTab({ q, role, stage, senderName }: { q: string; role: string; stage: number; senderName: string }) {
  const supabase = await createClient();
  let query = supabase.from("candidates").select("id, name, role, email").order("name").limit(50);
  // Every word, in any order ("Geetha Gundla" finds "Gundla Geetha"); a number searches mobiles.
  for (const w of q.trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
    const safe = w.replace(/[%_,()]/g, "");
    if (!safe) continue;
    query = /^\+?\d{3,}$/.test(safe) ? query.ilike("primary_phone", `%${safe.replace(/\D/g, "").slice(-10)}%`) : query.or(`name.ilike.%${safe}%,email.ilike.%${safe}%`);
  }
  if (role) query = query.eq("role", role);
  if (stage) query = query.eq("stage_id", stage);
  const [list, stages, setting] = await Promise.all([
    query,
    supabase.from("stages").select("id, name").order("position"),
    supabase.from("app_settings").select("value").eq("key", "email_settings").maybeSingle(),
  ]);
  const found = (list.data ?? []) as Omit<AssessmentRow, "sent">[];
  const log = await supabase.from("candidate_emails").select("candidate_id").eq("kind", "assessment").neq("mode", "test").eq("status", "sent").in("candidate_id", found.map((c) => c.id));
  const sent = new Set((log.data ?? []).map((l) => l.candidate_id as string));
  const settings = readEmailSettings(setting.data?.value);
  const error = list.error ?? log.error;
  const select = "h-9 rounded-lg border border-black/10 bg-white/80 px-2 text-sm";

  return (
    <>
      <PageHeader title="Mail" description="Round 1 job description and assessment email, sent from the HR account (about 100 a day). Tick people to send together, or open one to preview and send a test." />
      <Tabs active="assessment" />
      <form className="mb-3 flex flex-wrap gap-2">
        <input type="hidden" name="tab" value="assessment" />
        <Input name="q" defaultValue={q} placeholder="Search by name" aria-label="Search candidates by name" className="max-w-xs" />
        <select name="role" defaultValue={role} aria-label="Role" className={select}>
          <option value="">All roles</option>
          <option value="ZBM">ZBM</option>
          <option value="HOS">HOS</option>
        </select>
        <select name="stage" defaultValue={stage || ""} aria-label="Stage" className={select}>
          <option value="">All stages</option>
          {(stages.data ?? []).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <Button type="submit" variant="outline">Show</Button>
      </form>
      {error ? (
        <p className="text-sm text-red-700">Couldn&apos;t load candidates: {error.message}</p>
      ) : (
        <AssessmentList
          key={`${q}|${role}|${stage}`}
          rows={found.map((c) => ({ ...c, sent: sent.has(c.id) }))}
          source={settings.defaultSource}
          codes={{ ZBM: settings.roles.ZBM.code, HOS: settings.roles.HOS.code }}
          senderName={senderName}
          senderTitle={DEFAULT_SENDER_TITLE}
        />
      )}
      {found.length === 50 && <p className="mt-2 text-xs text-muted-foreground">Showing the first 50. Search or filter to narrow down.</p>}
    </>
  );
}

/** Mail: one tab per email type. The LOI tab lists everyone in the Mail stage (Selected). */
export default async function MailPage({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; role?: string; stage?: string }> }) {
  const me = await requireMailSender();
  const { tab, q, role, stage: stageParam } = await searchParams;
  if (tab === "assessment") {
    return (
      <AssessmentTab
        q={(typeof q === "string" ? q : "").trim().slice(0, 100)}
        role={role === "ZBM" || role === "HOS" ? role : ""}
        stage={Number(stageParam) || 0}
        senderName={me.full_name}
      />
    );
  }
  if (tab === "offer") {
    return (
      <>
        <PageHeader title="Mail" description="Offer letter emails." />
        <Tabs active="offer" />
        <p className="glass rounded-2xl p-12 text-center text-sm text-muted-foreground">The offer letter sender isn&apos;t built yet.</p>
      </>
    );
  }
  const supabase = await createClient();
  const [list, setting] = await Promise.all([
    supabase.rpc("mail_candidates"),
    supabase.from("app_settings").select("value").eq("key", "mail_stage_id").maybeSingle(),
  ]);
  const stageId = Number(setting.data?.value) || null;
  const { data: stage } = stageId ? await supabase.from("stages").select("id, name, color").eq("id", stageId).maybeSingle() : { data: null };

  return (
    <>
      <PageHeader
        title="Mail"
        description={`Welcome email with the Letter of Intent for everyone in ${stage?.name ?? "the Mail stage"}. Open a candidate to fill in their details, preview and send.`}
        actions={<MailServiceCheck />}
      />
      <Tabs active="loi" />
      {list.error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          Couldn&apos;t load the Mail list: {list.error.message}
          {/does not exist/i.test(list.error.message) && (
            <p className="mt-2">Run <b>0016_mail.sql</b> in Supabase → SQL Editor, then reload.</p>
          )}
        </div>
      ) : (
        <MailList rows={(list.data ?? []) as MailRow[]} stage={stage ?? null} senderName={me.full_name} />
      )}
    </>
  );
}
