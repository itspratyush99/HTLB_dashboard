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

export interface TestSnapshot {
  uploadId: string | null; // null = from the portal's sheet (2-hourly sync)
  uploadedAt: string;
  fileName: string;
  counts: { total: number; submitted: number; passed: number; in_progress: number; not_started: number } | null;
  people: { n: string | null; p: string; s: TestStatus; a: number | null; pc: number | null; at: string | null }[];
}

type Role = "ZBM" | "HOS";
type StageCount = { role: Role; key: string; name: string; count: number };

const FILTERS: ("all" | TestStatus | "passed")[] = ["all", "submitted", "passed", "in_progress", "not_started"];
const FILTER_LABEL: Record<(typeof FILTERS)[number], string> = { all: "All", submitted: "Submitted", passed: "80%+", in_progress: "In progress", not_started: "Not started" };
const STATUS_TONE: Record<TestStatus, string> = { submitted: "text-emerald-700", in_progress: "text-sky-700", not_started: "text-muted-foreground" };
const SHOWN = 300;

export function TestView({ snapshots, stageCounts }: { snapshots: Record<Role, TestSnapshot | null>; stageCounts: StageCount[] }) {
  const [role, setRole] = useState<Role>(snapshots.HOS && !snapshots.ZBM ? "HOS" : snapshots.ZBM && !snapshots.HOS ? "ZBM" : "HOS");
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [q, setQ] = useState("");
  const snap = snapshots[role];
  const c = snap?.counts;

  const shown = useMemo(() => {
    if (!snap) return [];
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return snap.people.filter(
      (p) =>
        (filter === "all" || (filter === "passed" ? p.s === "submitted" && (p.pc ?? 0) >= 80 : p.s === filter)) &&
        (!needle || (p.n ?? "").toLowerCase().includes(needle) || (digits.length >= 3 && p.p.includes(digits))),
    );
  }, [snap, filter, q]);

  const pct = (n: number) => (c && c.total ? `${Math.round((n / c.total) * 100)}%` : "");
  const countFor = (f: (typeof FILTERS)[number]) =>
    !c ? 0 : f === "all" ? c.total : f === "passed" ? c.passed : c[f];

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
              {FILTERS.map((f) => (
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
                  </TableRow>
                ))}
                {!shown.length && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">Nobody matches.</TableCell>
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
