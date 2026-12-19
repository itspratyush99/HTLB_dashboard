"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, RotateCcw, Search, UserPlus, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { deleteDuplicate, notDuplicate, reopenReview, settleReview } from "@/app/(app)/review/actions";
import type { ReviewDraft } from "@/lib/oneone/identify";
import { matchesSearch } from "@/lib/search";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface ReviewRow {
  id: number;
  key: string;
  kind: "other_role" | "maybe_same";
  role: "HOS" | "ZBM";
  status: "open" | "done" | "dismissed";
  decision: string | null;
  title: string;
  details: ReviewDraft["details"];
  candidate_ids: string[];
  created_at: string;
  resolved_at: string | null;
}

export interface DuplicateGroup {
  match_on: "mobile" | "email";
  value: string;
  ids: string[];
  names: string[];
  roles: string[];
  stages: string[];
  sources: string[];
  created: string[];
}

const KIND: Record<ReviewRow["kind"], { label: string; help: string }> = {
  other_role: {
    label: "Took the other test",
    help: "Same mobile or email, but they're in the tracker under the other role. Move them to the test's role, or keep both as separate people.",
  },
  maybe_same: {
    label: "Maybe the same person",
    help: "Not found by mobile or email, but the name looks like someone already here (same words in another order, or one name inside the other).",
  },
};
const SOURCE: Record<string, string> = { naukri: "Naukri", test_file: "From test file", manual: "Added by hand", interviewer_list: "Interviewer list" };
const DECISION: Record<string, string> = { same: "Same person", switch_role: "Moved to the test's role", new: "Added as a new person", found: "Found by the sync" };
const STATUS_TONE = { submitted: "text-emerald-700", in_progress: "text-sky-700", not_started: "text-muted-foreground" } as Record<string, string>;
const STATUS_LABEL = { submitted: "Submitted", in_progress: "In progress", not_started: "Not started" } as Record<string, string>;

export function ReviewView({ items, duplicates }: { items: ReviewRow[]; duplicates: DuplicateGroup[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [tab, setTab] = useState<"open" | "dups" | "done">("open");
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const open = items.filter((i) => i.status === "open");
  const done = items.filter((i) => i.status !== "open");
  const list = useMemo(() => {
    const base = tab === "open" ? open : done;
    return base.filter((i) => matchesSearch([i.details.row.name, i.details.row.phone, i.details.row.email, ...i.details.matches.flatMap((m) => [m.name, m.phone, m.email])], q));
  }, [tab, open, done, q]);
  const dups = useMemo(() => duplicates.filter((g) => matchesSearch([...g.names, g.value], q)), [duplicates, q]);

  async function run(key: string, fn: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) {
    setBusy(key);
    const r = await fn();
    setBusy(null);
    if (!r.ok) return toast.error("Couldn't save", { description: r.error });
    toast.success(done);
    start(() => router.refresh());
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-full bg-black/[0.05] p-1" role="tablist">
          {(
            [
              ["open", `To check ${open.length}`],
              ["dups", `Duplicates ${duplicates.length}`],
              ["done", `Settled ${done.length}`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={cn("rounded-full px-4 py-1.5 text-sm font-medium", tab === k ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Name, mobile or email" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {tab !== "dups" && (
        <div className="space-y-3">
          {!list.length && (
            <p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">
              {tab === "open" ? "Nothing to check. The sync adds anything it isn't sure about here." : "Nothing settled yet."}
            </p>
          )}
          {list.map((i) => {
            const r = i.details.row;
            return (
              <section key={i.id} className="glass rounded-2xl p-4">
                <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">{KIND[i.kind]?.label ?? i.kind}</span>
                  <span className="font-semibold">{i.title}</span>
                  {i.status !== "open" && (
                    <span className="ml-auto text-xs text-muted-foreground">
                      {i.status === "dismissed" ? "Ignored" : (DECISION[i.decision ?? ""] ?? i.decision)}
                      <button className="ml-2 inline-flex items-center gap-1 underline" onClick={() => run(`re${i.id}`, () => reopenReview({ id: i.id }), "Back on the list")}>
                        <RotateCcw className="size-3" /> Undo
                      </button>
                    </span>
                  )}
                </div>
                {i.status === "open" && <p className="mt-1 text-xs text-muted-foreground">{KIND[i.kind]?.help}</p>}

                <div className="mt-3 grid gap-2 md:grid-cols-[1fr_1.4fr]">
                  <div className="rounded-xl bg-white/60 p-3 text-sm">
                    <div className="mb-1 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">{i.details.testRole} test sheet</div>
                    <div className="font-medium">{r.name ?? "—"}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">{r.phone}{r.email ? ` · ${r.email}` : ""}</div>
                    <div className={cn("mt-1 text-xs font-medium", STATUS_TONE[r.status])}>
                      {STATUS_LABEL[r.status] ?? r.status}
                      {r.percentage !== null ? ` · ${r.percentage}%` : ""}
                      {r.submittedAt ? ` · ${r.submittedAt}` : ""}
                    </div>
                  </div>
                  <div className="space-y-2">
                    {i.details.matches.map((m) => (
                      <div key={m.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white/60 p-3 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="font-medium">
                            {m.name} <span className="ml-1 rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold">{m.role}</span>
                          </div>
                          <div className="text-xs text-muted-foreground tabular-nums">
                            {m.phone ?? "no mobile"}
                            {m.email ? ` · ${m.email}` : ""} · {m.stage} · <b>{m.why}</b>
                          </div>
                        </div>
                        {i.status === "open" && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!!busy}
                            onClick={() =>
                              run(
                                `${i.id}:${m.id}`,
                                () => settleReview({ id: i.id, decision: i.kind === "other_role" ? "switch_role" : "same", candidateId: m.id }),
                                m.role !== i.details.testRole ? `${m.name} moved to ${i.details.testRole}` : "Saved: same person",
                              )
                            }
                          >
                            {busy === `${i.id}:${m.id}` ? <Loader2 className="animate-spin" /> : <Check />}
                            {i.kind === "other_role" ? `Move to ${i.details.testRole}` : m.role !== i.details.testRole ? `Same person (move to ${i.details.testRole})` : "Same person"}
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {i.status === "open" && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" disabled={!!busy} onClick={() => run(`${i.id}:new`, () => settleReview({ id: i.id, decision: "new" }), "Added as a new person on the next sync")}>
                      {busy === `${i.id}:new` ? <Loader2 className="animate-spin" /> : <UserPlus />} Different person: add as new {i.details.testRole}
                    </Button>
                    <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => run(`${i.id}:x`, () => settleReview({ id: i.id, decision: "dismissed" }), "Ignored")}>
                      <X /> Ignore
                    </Button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {tab === "dups" && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Two records with the same mobile or email: in one role, or one of them added from a test file or by hand. Delete the extra one, or mark them as different people.
          </p>
          {!dups.length && <p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">No duplicates.</p>}
          {dups.map((g) => (
            <section key={`${g.match_on}:${g.value}`} className="glass rounded-2xl p-4">
              <div className="flex flex-wrap items-center gap-2">
                <Copy className="size-4 text-muted-foreground" />
                <span className="font-semibold">Same {g.match_on}: {g.value}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  disabled={!!busy}
                  onClick={() => run(`nd:${g.value}`, () => notDuplicate({ matchOn: g.match_on, value: g.value, ids: g.ids }), "Marked as different people")}
                >
                  <UsersRound /> Different people
                </Button>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {g.ids.map((id, k) => (
                  <div key={id} className="flex items-center gap-2 rounded-xl bg-white/60 p-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <div className="font-medium">
                        {g.names[k]} <span className="ml-1 rounded-full bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-semibold">{g.roles[k]}</span>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {g.stages[k]} · {SOURCE[g.sources[k]] ?? g.sources[k]} · added {g.created[k]}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!!busy}
                      onClick={() => {
                        if (!window.confirm(`Delete ${g.names[k]} (${g.roles[k]}, ${g.stages[k]})? The other record stays.`)) return;
                        void run(`del:${id}`, () => deleteDuplicate({ id }), `${g.names[k]} deleted`);
                      }}
                    >
                      {busy === `del:${id}` ? <Loader2 className="animate-spin" /> : <X />} Delete this one
                    </Button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
