"use client";

import { useEffect, useState } from "react";
import { Target } from "lucide-react";
import { getPulse } from "@/app/(app)/sessions/pulse-actions";
import type { PulseRow } from "@/lib/oneone/reports";

type Data = Extract<Awaited<ReturnType<typeof getPulse>>, { ok: true }>;
const time = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/**
 * Live numbers per interviewer: today, and this month against the monthly target (1:1s taken =
 * Selected + Rejected). Refreshes every minute and when the tab comes back into view.
 */
export function PulseCards() {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => getPulse().then((r) => live && r.ok && setData(r));
    load();
    const t = setInterval(load, 60_000);
    const onFocus = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, []);
  if (!data || !data.rows.length) return null;
  return (
    <section className="grid gap-3">
      <div className="flex items-baseline gap-2">
        <h2 className="text-base font-semibold">Today &amp; this month</h2>
        <span className="text-xs text-muted-foreground">
          Live · updated {time(data.at)} · target {data.target} taken per interviewer per month
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {data.rows.map((r) => (
          <Card key={r.id} r={r} target={data.target} daysLeft={data.daysLeft} />
        ))}
      </div>
    </section>
  );
}

function Card({ r, target, daysLeft }: { r: PulseRow; target: number; daysLeft: number }) {
  const done = r.month.taken;
  const pct = Math.min(100, Math.round((done / target) * 100));
  const left = Math.max(0, target - done);
  const perDay = daysLeft > 0 ? Math.ceil(left / daysLeft) : left;
  const t = r.today;
  const stat = (label: string, n: number, cls = "") => (
    <div className="rounded-xl bg-white/60 px-2 py-1.5 text-center dark:bg-white/5">
      <div className={`text-base font-semibold tabular-nums ${cls}`}>{n}</div>
      <div className="text-[10.5px] text-muted-foreground">{label}</div>
    </div>
  );
  return (
    <div className="glass rounded-3xl p-4">
      <div className="flex items-center gap-2">
        <span className="size-2.5 rounded-full" style={{ background: r.color }} />
        <span className="font-semibold">{r.name}</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-muted-foreground">
          <Target className="size-3.5" /> {done} / {target}
        </span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/[0.06]" role="progressbar" aria-valuenow={done} aria-valuemax={target} aria-label={`${r.name}: ${done} of ${target} taken this month`}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: r.color }} />
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        {pct}% of this month{left > 0 ? ` · ${perDay}/day needed for the ${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : " · target reached 🎉"}
      </p>
      <p className="mt-3 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Today</p>
      <div className="mt-1 grid grid-cols-4 gap-1.5">
        {stat("Aligned", t.aligned)}
        {stat("Taken", t.taken, "text-emerald-700")}
        {stat("No-show", t.noShow)}
        {stat("LOI sent", t.loiSent, "text-emerald-800")}
        {stat("Selected", t.selected)}
        {stat("Rejected", t.rejected, "text-red-700")}
        {stat("Upcoming", t.upcoming, "text-sky-700")}
        {stat("Not marked", t.notMarked, t.notMarked ? "text-amber-700" : "")}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        Month: {r.month.aligned} aligned · {r.month.noShow} no-show · {r.month.loiSent} LOI sent
      </p>
    </div>
  );
}
