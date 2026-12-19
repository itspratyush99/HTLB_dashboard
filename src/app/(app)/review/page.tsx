import { redirect } from "next/navigation";
import { getCurrentProfile } from "@/lib/supabase/server";
import { serviceClient } from "@/lib/oneone/sync";
import { PageHeader } from "@/components/page-header";
import { ReviewView, type DuplicateGroup, type ReviewRow } from "@/components/review/review-view";

export const metadata = { title: "Review" };
export const dynamic = "force-dynamic";

/** Review tab (admins): what the tracker couldn't settle by itself, in one place. */
export default async function ReviewPage() {
  const me = await getCurrentProfile();
  if (!me?.is_admin) redirect("/dashboard");
  const db = serviceClient();
  if (!db) {
    return (
      <>
        <PageHeader title="Review" description="SUPABASE_SERVICE_ROLE_KEY is missing in Vercel." />
      </>
    );
  }

  const [items, dups, dismissed] = await Promise.all([
    db.from("review_items").select("id, key, kind, role, status, decision, title, details, candidate_ids, created_at, updated_at, resolved_at").neq("kind", "duplicate").order("created_at", { ascending: false }).limit(500),
    db.rpc("duplicate_candidates"),
    db.from("review_items").select("key").eq("kind", "duplicate"),
  ]);
  const missing = items.error && /review_items|schema cache|does not exist/i.test(items.error.message);

  // Same mobile/email on two records: shown when it's within one role, or one of them came from a
  // test file or was added by hand (the same person applying for both roles on Naukri is normal).
  const skip = new Set((dismissed.data ?? []).map((d) => d.key as string));
  const groups = ((dups.data ?? []) as DuplicateGroup[]).filter(
    (g) => !skip.has(`dup:${g.match_on}:${g.value}`) && (new Set(g.roles).size < g.roles.length || g.sources.some((s) => s !== "naukri")),
  );
  // One group per set of records (mobile and email often point at the same pair).
  const seen = new Set<string>();
  const unique = groups.filter((g) => {
    const k = [...g.ids].sort().join(",");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  return (
    <>
      <PageHeader
        title="Review"
        description="What the tracker wasn't sure about. Settle each one here: the next sync (every 2 hours) follows what you decide."
      />
      {missing ? (
        <p className="glass rounded-2xl p-4 text-sm">Run <b>0022_find_people.sql</b> in Supabase (SQL editor) to switch this on.</p>
      ) : (
        <ReviewView items={(items.data ?? []) as ReviewRow[]} duplicates={unique} />
      )}
    </>
  );
}
