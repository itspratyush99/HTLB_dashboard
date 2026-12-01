import { requireFullMember } from "@/lib/supabase/server";
import { PageHeader } from "@/components/page-header";
import { GlobalSearch } from "@/components/search/global-search";

export const metadata = { title: "Search" };

export default async function SearchPage() {
  await requireFullMember();
  return (
    <>
      <PageHeader
        title="Global search"
        description="Drop a list (or paste names, mobiles, emails). The tracker finds them by mobile, email and name, shows possible matches, and makes the AI Sensy CSV."
      />
      <GlobalSearch />
    </>
  );
}
