import { notFound } from "next/navigation";
import { createClient, requireMailSender } from "@/lib/supabase/server";
import type { Role } from "@/lib/candidates/types";
import { normaliseName, readEmailSettings } from "@/lib/mail/assessment";
import { DEFAULT_SENDER_TITLE } from "@/lib/mail/config";
import { testAddresses } from "@/lib/mail/server";
import { AssessmentComposer, type AssessmentLogRow } from "@/components/mail/assessment-composer";

export const metadata = { title: "Assessment email" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMailSender();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();
  const [cand, setting, log] = await Promise.all([
    supabase.from("candidates").select("id, name, role, email").eq("id", id).maybeSingle(),
    supabase.from("app_settings").select("value").eq("key", "email_settings").maybeSingle(),
    supabase.from("candidate_emails").select("id, mode, to_address, status, error, created_at").eq("candidate_id", id).eq("kind", "assessment").order("created_at", { ascending: false }),
  ]);
  const c = cand.data as { id: string; name: string; role: Role; email: string | null } | null;
  if (!c) notFound();
  const settings = readEmailSettings(setting.data?.value);

  return (
    <AssessmentComposer
      candidate={c}
      initial={{
        fullName: normaliseName(c.name),
        firstName: "",
        source: settings.defaultSource,
        shortlistCode: settings.roles[c.role].code,
        senderName: me.full_name,
        senderTitle: DEFAULT_SENDER_TITLE,
      }}
      log={(log.data ?? []) as AssessmentLogRow[]}
      testAddresses={testAddresses(me.email)}
    />
  );
}
