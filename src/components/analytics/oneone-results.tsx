"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";
import { getOneOneResults } from "@/app/(app)/analytics/actions";
import type { ResultColumn } from "@/lib/analytics/oneone-results";
import { cn } from "@/lib/utils";

const ROWS: { key: keyof ResultColumn; label: string; help: string; strong?: boolean }[] = [
  { key: "aligned", label: "Total aligned", help: "1:1 sessions booked in these dates (cancelled ones left out)" },
  { key: "taken", label: "Sessions taken", help: "Sessions that happened: Selected or Rejected pressed, or the time has passed and the person is now at Selected, LOI Sent or later, or Rejected" },
  { key: "noShow", label: "No-show", help: "Sessions marked No-show" },
  { key: "rejected", label: "Rejected", help: "People from these sessions now at Rejected" },
  { key: "loi", label: "LOI sent", help: "People from these sessions now at LOI Sent or later" },
  { key: "loiPct", label: "LOI %", help: "LOI sent ÷ sessions taken", strong: true },
  { key: "again", label: "Taken again (extra sessions)", help: "Sessions beyond each person's first in these dates (rebooked or moved)" },
];

const fmt = (c: ResultColumn, k: keyof ResultColumn) => {
  if (k === "loiPct") return c.loiPct === null ? "–" : `${(c.loiPct * 100).toFixed(1)}%`;
  return String(c[k] ?? 0);
};

/** Per-interviewer 1:1 results for the page's dates and role, like a hand-made weekly report. */
export function OneOneResults({ from, to, role }: { from: string; to: string; role: "HOS" | "ZBM" | null }) {
  const [data, setData] = useState<{ columns: ResultColumn[]; total: ResultColumn } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!from || !to || from > to) return;
    let live = true;
    setLoading(true);
    getOneOneResults({ from, to, role }).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.ok) {
        setData({ columns: r.columns, total: r.total });
        setError(null);
      } else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [from, to, role]);

  const cols = data ? [...data.columns, data.total] : [];
  return (
    <section className="glass rounded-3xl p-4 sm:p-6">
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 className="text-base font-semibold">1:1 results per interviewer</h2>
        <p className="text-xs text-muted-foreground">
          Sessions in the dates above{role ? ` (${role})` : ""}. Hover a row for what it counts.{" "}
          <Link href="/one-one?who=all" className="underline">
            See the sessions
          </Link>
        </p>
        {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
      </div>
      {error ? (
        <p className="text-sm text-red-700">{error}</p>
      ) : !data ? null : !data.columns.length ? (
        <p className="text-sm text-muted-foreground">No 1:1 sessions in these dates.</p>
      ) : (
        <div className={cn("overflow-x-auto transition-opacity", loading && "opacity-60")}>
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-black/10 text-left">
                <th className="py-2 pr-4 font-medium text-muted-foreground" />
                {cols.map((c) => (
                  <th key={c.name} className="py-2 pr-4 text-right font-semibold tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      {c.color && <span className="size-2 rounded-full" style={{ background: c.color }} />}
                      {c.name}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ROWS.map((r) => (
                <tr key={r.key} className={cn("border-b border-black/5 last:border-0", r.strong && "font-semibold")}>
                  <td className="py-2 pr-4" title={r.help}>
                    <span className="cursor-help underline decoration-dotted decoration-black/20 underline-offset-4">{r.label}</span>
                  </td>
                  {cols.map((c, i) => (
                    <td key={c.name} className={cn("py-2 pr-4 text-right tabular-nums", i === cols.length - 1 && "font-semibold")}>
                      {fmt(c, r.key)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
