import { notFound } from "next/navigation";
import { createClient, requireMailSender, toViewer } from "@/lib/supabase/server";
import type { Interviewer, Role, Stage } from "@/lib/candidates/types";
import { coerceDraft, defaultDraft } from "@/lib/mail/draft";
import { testAddresses } from "@/lib/mail/server";
import { MailComposer, type EmailLogRow } from "@/components/mail/mail-composer";

export const metadata = { title: "Compose email" };
export const dynamic = "force-dynamic";
// Making the LOI and waiting for Gmail can take several seconds.
export const maxDuration = 60;

export default async function ComposeMailPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMailSender();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [cand, draft, log, stages, interviewers] = await Promise.all([
    supabase.from("candidates").select("id, name, role, email, current_location, stage:stages(id, name, color)").eq("id", id).maybeSingle(),
    supabase.from("mail_drafts").select("details, updated_at").eq("candidate_id", id).maybeSingle(),
    supabase
      .from("candidate_emails")
      .select("id, mode, to_address, cc, subject, status, error, loi_attached, created_at, sender:profiles!candidate_emails_sent_by_fkey(full_name)")
      .eq("candidate_id", id)
      .eq("kind", "welcome")
      .order("created_at", { ascending: false }),
    supabase.from("stages").select("id, name, color, position, requires_interviewer, is_default").order("position"),
    supabase.from("interviewers").select("id, name, color, is_active").order("name"),
  ]);
  if (!cand.data) notFound();
  const c = cand.data as unknown as { id: string; name: string; role: Role; email: string | null; current_location: string | null; stage: { id: number; name: string; color: string } | null };

  const fallback = defaultDraft(c, me.full_name);
  const initial = draft.data ? coerceDraft(draft.data.details, fallback, c.role) : fallback;

  return (
    <MailComposer
      candidate={{ id: c.id, name: c.name, role: c.role, email: c.email, stage: c.stage }}
      initialDraft={initial}
      hasSavedDraft={!!draft.data}
      log={(log.data ?? []) as unknown as EmailLogRow[]}
      me={{ email: me.email, name: me.full_name }}
      testAddresses={testAddresses(me.email)}
      stages={(stages.data ?? []) as Stage[]}
      interviewers={(interviewers.data ?? []) as Interviewer[]}
      viewer={toViewer(me)}
    />
  );
}
