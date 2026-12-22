import { RolePage } from "@/components/candidates/role-page";
import { requireFullMember } from "@/lib/supabase/server";

export const metadata = { title: "ZBM" };

export default async function ZbmPage() {
  await requireFullMember(); // interviewer logins use "My candidates"
  return <RolePage role="ZBM" />;
}
