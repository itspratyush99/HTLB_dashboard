import { createClient, requireMailSender } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { MailList, type MailRow } from "@/components/mail/mail-list";
import { MailServiceCheck } from "@/components/mail/mail-service-check";

export const metadata = { title: "Mail" };
export const dynamic = "force-dynamic";

/** Mail: everyone in the Mail stage (Selected), ready for their welcome email + Letter of Intent. */
export default async function MailPage() {
  const me = await requireMailSender();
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
      {list.error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-6 text-sm text-red-800">
          Couldn&apos;t load the Mail list: {list.error.message}
          {/does not exist/i.test(list.error.message) && (
            <p className="mt-2">Run <b>0015_mail.sql</b> in Supabase → SQL Editor, then reload.</p>
          )}
        </div>
      ) : (
        <MailList rows={(list.data ?? []) as MailRow[]} stage={stage ?? null} senderName={me.full_name} />
      )}
    </>
  );
}
