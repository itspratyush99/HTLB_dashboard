import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireFullMember } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { StageListWizard } from "@/components/upload/stage-list-wizard";

export const metadata = { title: "Upload stage list" };

export default async function StageListPage() {
  await requireFullMember(); // interviewer logins can't open this page
  return (
    <>
      <PageHeader
        title="Upload stage list"
        description="Everyone in the file moves to the stage you choose, e.g. LOI Received. You see a preview first."
        actions={<Button asChild variant="ghost" size="sm"><Link href="/uploads"><ArrowLeft /> Upload History</Link></Button>}
      />
      <StageListWizard />
    </>
  );
}
