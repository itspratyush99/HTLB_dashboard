"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getSessionStats, type Person, type Step } from "@/app/(app)/sessions/actions";
import { type CalcRow, type Entry, type Metric } from "@/lib/analytics/sessions-calc";
import { Button } from "@/components/ui/button";
import { MarkUnmarkedDialog } from "@/components/sessions/mark-unmarked-dialog";
import { PulseCards } from "@/components/sessions/pulse-cards";
import { ReportSettingsCard } from "@/components/sessions/report-settings";
import { cn } from "@/lib/utils";

type Data = Extract<Awaited<ReturnType<typeof getSessionStats>>, { ok: true }>;

const COLS: { key: Metric; label: string; help: string }[] = [
  { key: "aligned", label: "Aligned", help: "1:1s with this interviewer in the dates (a No-show that was later rescheduled still counts)" },
  { key: "taken", label: "Taken", help: "Selected + Rejected" },
  { key: "selected", label: "Selected", help: "Marked Selected" },
  { key: "rejected", label: "Rejected", help: "Marked Rejected" },
  { key: "noShow", label: "No-show", help: "Marked No-show" },
  { key: "notMarked", label: "Not marked", help: "Time has passed, no button pressed yet" },
  { key: "upcoming", label: "Upcoming", help: "Still to happen" },
  { key: "movedAway", label: "Moved away", help: "Booked with them, moved to someone else before it happened (not in Aligned)" },
  { key: "loi", label: "LOI", help: "People they marked Selected (1:1 in these dates) who are now at LOI Sent or later" },
  { key: "loiSent", label: "LOI sent", help: "People moved to LOI Sent in these dates, whenever their 1:1 was, credited to their interviewer then" },
];
const RESULT: Record<Entry["result"], string> = { selected: "Selected", rejected: "Rejected", no_show: "No-show", not_marked: "Not marked", upcoming: "Upcoming", moved: "Moved away", loi_sent: "LOI sent" };
const STEP_COLOR: Record<Step["label"], string> = {
  Selected: "text-emerald-700",
  Rejected: "text-red-700",
  "No-show": "text-slate-500",
  "Not marked": "text-amber-700",
  Upcoming: "text-sky-700",
  Moved: "text-violet-700",
  "LOI sent": "text-emerald-800 font-semibold",
};

const IST = "Asia/Kolkata";
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const short = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short" }).format(new Date(iso));
const full = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);

function presets(): { label: string; from: string; to: string }[] {
  const today = dayKey(new Date());
  const [y, m] = today.split("-").map(Number);
  const firstThis = `${y}-${String(m).padStart(2, "0")}-01`;
  const lastMonth = m === 1 ? { y: y - 1, m: 12 } : { y, m: m - 1 };
  const firstLast = `${lastMonth.y}-${String(lastMonth.m).padStart(2, "0")}-01`;
  const endLast = dayKey(new Date(Date.parse(`${firstThis}T00:00:00+05:30`) - 86_400_000));
  const dow = (new Date(`${today}T12:00:00+05:30`).getUTCDay() + 6) % 7; // Monday = 0
  const monday = dayKey(new Date(Date.parse(`${today}T12:00:00+05:30`) - dow * 86_400_000));
  return [
    { label: "Today", from: today, to: today },
    { label: "This week", from: monday, to: today },
    { label: "This month", from: firstThis, to: today },
    { label: "Last month", from: firstLast, to: endLast },
  ];
}

function download(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function SessionsCalc() {
  const ps = useMemo(presets, []);
  const [from, setFrom] = useState(ps[2].from);
  const [to, setTo] = useState(ps[2].to);
  const [role, setRole] = useState<"HOS" | "ZBM" | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [cell, setCell] = useState<{ iv: number | null | "all"; metric: Metric } | null>(null);
  const [marking, setMarking] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!from || !to || from > to) return;
    let live = true;
    setLoading(true);
    getSessionStats({ from, to, role }).then((r) => {
      if (!live) return;
      setLoading(false);
      if (r.ok) {
        setData(r);
        setError(null);
      } else setError(r.error);
    });
    return () => {
      live = false;
    };
  }, [from, to, role, reload]);

  const ivName = (id: number | null | undefined) => (id == null ? "No interviewer" : (data?.interviewers.find((i) => i.id === id)?.name ?? `#${id}`));
  const ivColor = (id: number | null) => data?.interviewers.find((i) => i.id === id)?.color ?? "#94a3b8";

  const entries: Entry[] = useMemo(() => {
    if (!data || !cell) return [];
    if (cell.iv === "all") return data.rows.flatMap((r) => data.cells[`${r.id}|${cell.metric}`] ?? []);
    return data.cells[`${cell.iv}|${cell.metric}`] ?? [];
  }, [data, cell]);
  const sortedEntries = [...entries].sort((a, b) => a.at.localeCompare(b.at));
  const notMarked = data?.total.counts.notMarked ?? 0;

  const tableCsv = () => {
    if (!data) return;
    const head = ["Interviewer", ...COLS.map((c) => c.label), "Show-up %", "Selected→LOI %"];
    const line = (name: string, r: CalcRow) => [name, ...COLS.map((c) => r.counts[c.key]), pct(r.showUpPct), pct(r.loiPct)];
    download(`sessions_${from}_to_${to}${role ? `_${role}` : ""}.csv`, [head, ...data.rows.map((r) => line(ivName(r.id), r)), ...(data.only === null ? [line("Total", data.total)] : [])]);
  };
  const listCsv = () => {
    if (!data || !cell) return;
    const head = ["Name", "Role", "Interviewer", "1:1 date", "Result", "Now", "1:1 path"];
    const path = (cid: string) => (data.journeys[cid] ?? []).map((s) => `${s.interviewer_id ? ivName(s.interviewer_id) + " " : ""}${short(s.at)} ${s.label}${s.to ? ` to ${ivName(s.to)}` : ""}`).join(" → ");
    download(`sessions_${cell.metric}_${from}_to_${to}.csv`, [
      head,
      ...sortedEntries.map((e) => {
        const p: Person | undefined = data.people[e.candidate_id];
        return [p?.name ?? "", p?.role ?? "", ivName(e.interviewer_id), full(e.at), RESULT[e.result], p?.stage ?? "", path(e.candidate_id)];
      }),
    ]);
  };

  const series = data?.rows.filter((r) => r.counts.aligned > 0).map((r) => r.id) ?? [];
  const chart = (data?.daily ?? []).map((d) => ({ day: short(`${d.day}T12:00:00+05:30`), ...Object.fromEntries(series.map((id) => [ivName(id), d.byInterviewer[String(id)] ?? 0])) }));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-[32px] sm:leading-tight">Sessions</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          How many 1:1s each interviewer took between two dates, and who they were. Every 1:1 counts for the person it was with: a No-show with Parul that was rebooked to
          Gurleen is one No-show for Parul and one session for Gurleen. Click any number to see the people.
        </p>
      </div>

      <PulseCards />

      {/* Controls */}
      <div className="glass flex flex-wrap items-end gap-3 rounded-3xl p-4">
        <div className="flex flex-wrap gap-1.5">
          {ps.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => {
                setFrom(p.from);
                setTo(p.to);
              }}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium", from === p.from && to === p.to ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/70 hover:bg-white")}
            >
              {p.label}
            </button>
          ))}
        </div>
        <label className="grid gap-1 text-xs font-medium">
          From
          <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="h-9 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal" />
        </label>
        <label className="grid gap-1 text-xs font-medium">
          To
          <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="h-9 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal" />
        </label>
        <div className="flex gap-1.5">
          {([null, "HOS", "ZBM"] as const).map((r) => (
            <button
              key={r ?? "all"}
              type="button"
              onClick={() => setRole(r)}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium", role === r ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/70 hover:bg-white")}
            >
              {r ?? "HOS + ZBM"}
            </button>
          ))}
        </div>
        {loading && <Loader2 className="mb-2 size-4 animate-spin text-muted-foreground" />}
        <Button size="sm" variant="outline" className="ml-auto" onClick={tableCsv} disabled={!data}>
          <Download /> CSV
        </Button>
      </div>

      {error && <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}

      {data && notMarked > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span className="flex-1">
            <b>{notMarked}</b> past session{notMarked === 1 ? " is" : "s are"} not marked yet in these dates, so these numbers aren&apos;t complete.{" "}
            <button type="button" className="underline" onClick={() => setCell({ iv: "all", metric: "notMarked" })}>
              See who
            </button>
          </span>
          <Button size="sm" onClick={() => setMarking(true)}>
            Mark them now
          </Button>
        </div>
      )}
      <MarkUnmarkedDialog open={marking} onClose={() => setMarking(false)} onDone={() => setReload((n) => n + 1)} />
      {data && !data.movesLogged && (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">Run 0027_session_moves.sql in Supabase so No-shows that were rescheduled to someone else are counted too.</p>
      )}

      {/* Table */}
      {data && (
        <section className={cn("glass overflow-x-auto rounded-3xl p-4 transition-opacity sm:p-6", loading && "opacity-60")}>
          {!data.rows.length ? (
            <p className="text-sm text-muted-foreground">No 1:1 sessions in these dates.</p>
          ) : (
            <table className="w-full min-w-[56rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-black/10">
                  <th className="py-2 pr-3 font-medium">Interviewer</th>
                  {COLS.map((c) => (
                    <th key={c.key} className="py-2 pr-3 text-right font-medium" title={c.help}>
                      {c.label}
                    </th>
                  ))}
                  <th className="py-2 pr-3 text-right font-medium" title="Taken ÷ (Taken + No-show)">
                    Show-up
                  </th>
                  <th className="py-2 text-right font-medium" title="LOI ÷ Selected">
                    Selected→LOI
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...data.rows, ...(data.only === null && data.rows.length > 1 ? [{ ...data.total, id: "all" as const }] : [])].map((r) => {
                  const iv = r.id as number | null | "all";
                  return (
                    <tr key={String(iv)} className={cn("border-b border-black/5 last:border-0", iv === "all" && "font-semibold")}>
                      <td className="py-2 pr-3">
                        <span className="inline-flex items-center gap-2">
                          {iv !== "all" && <span className="size-2.5 rounded-full" style={{ background: ivColor(iv) }} />}
                          {iv === "all" ? "Total" : ivName(iv)}
                        </span>
                      </td>
                      {COLS.map((c) => {
                        const n = r.counts[c.key];
                        const on = cell && cell.iv === iv && cell.metric === c.key;
                        return (
                          <td key={c.key} className="py-1 pr-3 text-right">
                            <button
                              type="button"
                              disabled={!n}
                              onClick={() => setCell(on ? null : { iv, metric: c.key })}
                              className={cn(
                                "min-w-9 rounded-lg px-2 py-1 disabled:cursor-default disabled:text-muted-foreground/50",
                                n && "hover:bg-primary/10",
                                on && "bg-primary text-primary-foreground hover:bg-primary",
                                c.key === "notMarked" && n && !on && "text-amber-700",
                              )}
                            >
                              {n}
                            </button>
                          </td>
                        );
                      })}
                      <td className="py-2 pr-3 text-right">{pct(r.showUpPct)}</td>
                      <td className="py-2 text-right">{pct(r.loiPct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </section>
      )}

      {/* People behind a number */}
      {data && cell && (
        <section className="glass rounded-3xl p-4 sm:p-6">
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold">
              {cell.iv === "all" ? "Everyone" : ivName(cell.iv)} · {COLS.find((c) => c.key === cell.metric)?.label} · {sortedEntries.length}
            </h2>
            <Button size="sm" variant="outline" onClick={listCsv}>
              <Download /> CSV
            </Button>
            <button type="button" className="ml-auto text-xs text-muted-foreground underline" onClick={() => setCell(null)}>
              Close
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[48rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b border-black/10">
                  <th className="py-2 pr-3 font-medium">Name</th>
                  <th className="py-2 pr-3 font-medium">1:1</th>
                  <th className="py-2 pr-3 font-medium">Now</th>
                  <th className="py-2 font-medium">1:1 path</th>
                </tr>
              </thead>
              <tbody>
                {sortedEntries.map((e, i) => {
                  const p = data.people[e.candidate_id];
                  return (
                    <tr key={`${e.candidate_id}-${e.at}-${i}`} className="border-b border-black/5 align-top last:border-0">
                      <td className="py-2 pr-3 font-medium">
                        {p?.name ?? "—"} <span className="text-xs font-normal text-muted-foreground">{p?.role}</span>
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 tabular-nums">
                        {full(e.at)}
                        {cell.iv === "all" && <span className="text-muted-foreground"> · {ivName(e.interviewer_id)}</span>}
                        {e.recovered && <span className="ml-1 text-xs text-muted-foreground" title="Recovered from the Activity Log: the date is when No-show was pressed">(from history)</span>}
                      </td>
                      <td className="py-2 pr-3">
                        {p?.stage && (
                          <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: `${p.stageColor}22`, color: p.stageColor }}>
                            {p.stage}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-xs leading-6">
                        {(data.journeys[e.candidate_id] ?? []).map((s, j) => (
                          <span key={j}>
                            {j > 0 && <span className="text-muted-foreground"> → </span>}
                            <span className="whitespace-nowrap">
                              {s.interviewer_id != null && <span className="font-medium">{ivName(s.interviewer_id)} </span>}
                              <span className="text-muted-foreground">{short(s.at)} </span>
                              <span className={STEP_COLOR[s.label]}>
                                {s.label === "Moved" ? `moved to ${ivName(s.to)}` : s.label}
                              </span>
                            </span>
                          </span>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Daily chart */}
      {data && chart.length > 1 && (
        <section className="glass rounded-3xl p-4 sm:p-6">
          <h2 className="text-base font-semibold">1:1s per day</h2>
          <p className="mb-3 text-xs text-muted-foreground">Aligned sessions per interviewer, by session date.</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chart} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(0,0,0,0.06)" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ borderRadius: 12, fontSize: 12 }} />
                {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} />}
                {series.map((id) => (
                  <Line key={String(id)} type="monotone" dataKey={ivName(id)} stroke={ivColor(id)} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} activeDot={{ r: 5 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
      <ReportSettingsCard />
    </div>
  );
}
