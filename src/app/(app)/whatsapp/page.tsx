import { createClient, requireFullMember } from "@/lib/supabase/server";
import type { Interviewer, Stage } from "@/lib/candidates/types";
import { PageHeader } from "@/components/page-header";
import { WhatsAppView } from "@/components/whatsapp/whatsapp-view";

export const metadata = { title: "WhatsApp" };
export const dynamic = "force-dynamic";

export default async function WhatsAppPage() {
  const viewer = await requireFullMember();
  const supabase = await createClient();
  const [stages, interviewers] = await Promise.all([
    supabase.from("stages").select("id, name, color, position, requires_interviewer, is_default").order("position"),
    supabase.from("interviewers").select("id, name, color, is_active").order("name"),
  ]);
  return (
    <>
      <PageHeader
        title="WhatsApp"
        description="Messages sent from the tracker through AI Sensy: delivered, read, replied or failed, as AI Sensy reports them. Click a name to open the candidate."
      />
      <WhatsAppView stages={(stages.data ?? []) as Stage[]} interviewers={(interviewers.data ?? []) as Interviewer[]} viewer={viewer} />
    </>
  );
}
