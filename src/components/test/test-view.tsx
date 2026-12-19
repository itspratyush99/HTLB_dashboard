"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ClipboardCheck, Search, Upload } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { TEST_STATUS_LABEL, type TestStatus } from "@/lib/test-results/parse";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { matchesSearch } from "@/lib/search";

export interface TestSnapshot {
  uploadId: string | null; // null = from the portal's sheet (2-hourly sync)
  uploadedAt: string;
  fileName: string;
  counts: { total: number; submitted: number; passed: number; in_progress: number; not_started: number } | null;
  people: { n: string | null; p: string; s: TestStatus; a: number | null; pc: number | null; at: string | null; w?: AlignWhy; wm?: string }[];
}

/** From the 2-hourly sync: why someone who submitted has or hasn't got a 1:1. */
type AlignWhy = "aligned" | "booked" | "to_book" | "before_cutoff" | "below_mark" | "not_in_tracker" | "review" | "further_along" | "no_email" | "no_slot" | "booking_off" | "error";
const WHY: Record<AlignWhy, { label: string; tone: string }> = {
  aligned: { label: "1:1 aligned", tone: "text-emerald-700" },
  booked: { label: "1:1 booked now", tone: "text-emerald-700" },
  to_book: { label: "Will be booked on the next sync", tone: "text-sky-700" },
  before_cutoff: { label: "Submitted before the automatic 1:1s started", tone: "text-muted-foreground" },
  below_mark: { label: "Score under the 1:1 mark", tone: "text-muted-foreground" },
  not_in_tracker: { label: "Not in the tracker", tone: "text-red-700" },
  review: { label: "Waiting on the Review tab (admin)", tone: "text-amber-700" },
  further_along: { label: "Already past Test Cleared", tone: "text-muted-foreground" },
  no_email: { label: "No email on the sheet", tone: "text-red-700" },
  no_slot: { label: "No free 1:1 slot", tone: "text-amber-700" },
  booking_off: { label: "Booking is off", tone: "text-amber-700" },
  error: { label: "Day.Schedule refused the booking", tone: "text-red-700" },
};
const notAligned = (p: TestSnapshot["people"][number]) => p.s === "submitted" && !!p.w && p.w !== "aligned" && p.w !== "booked";

type Role = "ZBM" | "HOS";
type StageCount = { role: Role; key: string; name: string; count: number };

const FILTERS: ("all" | TestStatus | "passed" | "not_aligned")[] = ["all", "submitted", "passed", "not_aligned", "in_progress", "not_started"];
const FILTER_LABEL: Record<(typeof FILTERS)[number], string> = { all: "All", submitted: "Submitted", passed: "80%+", not_aligned: "Submitted, no 1:1", in_progress: "In progress", not_started: "Not started" };
const STATUS_TONE: Record<TestStatus, string> = { submitted: "text-emerald-700", in_progress: "text-sky-700", not_started: "text-muted-foreground" };
const SHOWN = 300;

export function TestView({ snapshots, stageCounts }: { snapshots: Record<Role, TestSnapshot | null>; stageCounts: StageCount[] }) {
  const [role, setRole] = useState<Role>(snapshots.HOS && !snapshots.ZBM ? "HOS" : snapshots.ZBM && !snapshots.HOS ? "ZBM" : "HOS");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [q, setQ] = useState("");
  const [why, setWhy] = useState<AlignWhy | "">("");
  const snap = snapshots[role];
  const hasWhy = !!snap?.people.some((p) => p.w);
  const whyCounts = useMemo(() => {
    const m = new Map<AlignWhy, number>();
    for (const p of snap?.people ?? []) if (notAligned(p)) m.set(p.w!, (m.get(p.w!) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [snap]);
  const c = snap?.counts;

  const shown = useMemo(() => {
    if (!snap) return [];
    return snap.people.filter(
      (p) =>
        (filter === "all" ||
          (filter === "passed" ? p.s === "submitted" && (p.pc ?? 0) >= 80 : filter === "not_aligned" ? notAligned(p) && (!why || p.w === why) : p.s === filter)) &&
        matchesSearch([p.n, p.p], q),
    );
  }, [snap, filter, q, why]);

  const pct = (n: number) => (c && c.total ? `${Math.round((n / c.total) * 100)}%` : "");
  const countFor = (f: (typeof FILTERS)[number]) =>
    !c ? 0 : f === "all" ? c.total : f === "passed" ? c.passed : f === "not_aligned" ? (snap?.people.filter(notAligned).length ?? 0) : c[f];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-full bg-black/[0.05] p-1" role="tablist" aria-label="Test">
          {(["ZBM", "HOS"] as Role[]).map((r) => (
            <button
              key={r}
              role="tab"
              aria-selected={role === r}
              onClick={() => setRole(r)}
              className={cn("rounded-full px-4 py-1.5 text-sm font-medium", role === r ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              {r} test
            </button>
          ))}
        </div>
        {snap && (
          <span className="text-xs text-muted-foreground">
            {snap.uploadId ? (
              <>
                From <b className="text-foreground">{snap.fileName}</b>, uploaded {formatDateTime(snap.uploadedAt)} ·{" "}
                <Link className="underline" href={`/uploads/${snap.uploadId}`}>details</Link>
              </>
            ) : (
              <>
                From the <b className="text-foreground">portal&apos;s sheet</b>, synced {formatDateTime(snap.uploadedAt)} (every 2 hours)
              </>
            )}
          </span>
        )}
        <Button asChild size="sm" variant="outline" className="ml-auto">
          <Link href="/uploads/test-results"><Upload /> Upload test results</Link>
        </Button>
      </div>

      {!snap && (
        <div className="glass flex flex-col items-center gap-3 rounded-3xl p-10 text-center">
          <ClipboardCheck className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            No {role} test file uploaded yet (with the &quot;Which test is this?&quot; choice). Upload the latest {role} assessment export to see the numbers here.
          </p>
        </div>
      )}

      {snap && c && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Big label="Total" value={c.total} sub="everyone with access" />
            <Big label="Submitted" value={c.submitted} sub={`${pct(c.submitted)} · ${c.passed} scored 80%+`} tone="good" />
            <Big label="80% and above" value={c.passed} sub={c.submitted ? `${Math.round((c.passed / c.submitted) * 100)}% of submitted` : ""} tone="good" />
            <Big label="In progress" value={c.in_progress} sub={`${pct(c.in_progress)} · answered 1 or more`} tone="info" />
            <Big label="Not started" value={c.not_started} sub={`${pct(c.not_started)} · logged in, 0 answered`} />
          </div>

          <div className="glass rounded-2xl p-3 text-sm">
            <span className="mr-2 text-xs font-medium text-muted-foreground">{role} in the tracker now:</span>
            {stageCounts
              .filter((s) => s.role === role)
              .map((s, i) => (
                <span key={s.key} className="whitespace-nowrap">
                  {i > 0 && <span className="mx-2 text-muted-foreground">·</span>}
                  {s.name} <b className="tabular-nums">{s.count}</b>
                </span>
              ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1">
              {FILTERS.filter((f) => f !== "not_aligned" || hasWhy).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium",
                    filter === f ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/60 hover:bg-white",
                  )}
                >
                  {FILTER_LABEL[f]} <span className="opacity-70">{countFor(f)}</span>
                </button>
              ))}
            </div>
            <div className="relative ml-auto w-full sm:w-72">
              <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Name or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          {filter === "not_aligned" && (
            <div className="glass space-y-2 rounded-2xl p-3 text-sm">
              <p className="text-xs text-muted-foreground">
                Everyone who submitted the {role} test but has no 1:1 yet, and why. &quot;Not in the tracker&quot; and &quot;Waiting on the Review tab&quot; need an admin; the
                rest follow the rules in Settings → 1:1 (score mark, start date).
              </p>
              <div className="flex flex-wrap gap-1">
                <button onClick={() => setWhy("")} className={cn("rounded-full border px-3 py-1 text-xs font-medium", !why ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/60")}>
                  All reasons
                </button>
                {whyCounts.map(([w, n]) => (
                  <button key={w} onClick={() => setWhy(w)} className={cn("rounded-full border px-3 py-1 text-xs font-medium", why === w ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/60")}>
                    {WHY[w]?.label ?? w} <span className="opacity-70">{n}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="glass overflow-x-auto rounded-2xl">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Mobile</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Answered</TableHead>
                  <TableHead className="text-right">Score</TableHead>
                  <TableHead>Submitted</TableHead>
                  {hasWhy && <TableHead>1:1</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.slice(0, SHOWN).map((p, i) => (
                  <TableRow key={`${p.p}-${i}`}>
                    <TableCell className="font-medium">{p.n ?? "—"}</TableCell>
                    <TableCell className="tabular-nums">{p.p}</TableCell>
                    <TableCell className={cn("text-xs font-medium", STATUS_TONE[p.s])}>{TEST_STATUS_LABEL[p.s]}</TableCell>
                    <TableCell className="text-right tabular-nums">{p.a ?? "—"}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", p.pc !== null && p.pc >= 80 && "font-semibold text-emerald-700")}>{p.pc === null ? "—" : `${p.pc}%`}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{p.at ?? "—"}</TableCell>
                    {hasWhy && (
                      <TableCell className={cn("text-xs", p.w && WHY[p.w]?.tone)}>
                        {p.w ? (WHY[p.w]?.label ?? p.w) : ""}
                        {p.wm && <span className="block text-[11px] text-muted-foreground">{p.wm}</span>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
                {!shown.length && (
                  <TableRow>
                    <TableCell colSpan={hasWhy ? 7 : 6} className="py-8 text-center text-sm text-muted-foreground">Nobody matches.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
            {shown.length > SHOWN && <p className="p-3 text-xs text-muted-foreground">Showing {SHOWN} of {shown.length}. Search or pick a status to narrow it down.</p>}
          </div>
        </>
      )}
    </div>
  );
}

function Big({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "good" | "info" }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-3xl font-semibold tabular-nums", tone === "good" && "text-emerald-700", tone === "info" && "text-sky-700")}>
        {value.toLocaleString("en-IN")}
      </div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
