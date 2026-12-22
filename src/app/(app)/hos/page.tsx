import { RolePage } from "@/components/candidates/role-page";
import { requireFullMember } from "@/lib/supabase/server";

export const metadata = { title: "HOS" };

export default async function HosPage() {
  await requireFullMember(); // interviewer logins use "My candidates"
  return <RolePage role="HOS" />;
}
