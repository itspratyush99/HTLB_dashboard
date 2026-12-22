"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, Clock, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { saveWorkingHours } from "@/app/(app)/one-one/actions";
import { DAY_NAMES, type HostHours, type Range, type WorkingHours } from "@/lib/oneone/hours";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const timeCls = "h-8 w-[8rem] rounded-lg border border-black/10 bg-white/80 px-2 text-sm tabular-nums";
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Mon … Sun

const label12 = (hm: string) => {
  const [h, m] = hm.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const summary = (rs: Range[]) => (rs.length ? rs.map((r) => `${label12(r.from)}–${label12(r.to)}`).join(", ") : "Off");

function RangeEditor({ ranges, onChange, emptyLabel = "Off" }: { ranges: Range[]; onChange: (r: Range[]) => void; emptyLabel?: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {ranges.length === 0 && <span className="text-xs text-muted-foreground">{emptyLabel}</span>}
      {ranges.map((r, i) => (
        <span key={i} className="inline-flex items-center gap-1">
          <input type="time" step={300} className={timeCls} value={r.from} onChange={(e) => onChange(ranges.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)))} />
          <span className="text-xs text-muted-foreground">to</span>
          <input type="time" step={300} className={timeCls} value={r.to} onChange={(e) => onChange(ranges.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)))} />
          <button type="button" title="Remove" className="rounded-full p-1 text-muted-foreground hover:bg-black/[0.05] hover:text-red-700" onClick={() => onChange(ranges.filter((_, j) => j !== i))}>
            <Trash2 className="size-3.5" />
          </button>
        </span>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs text-primary hover:bg-primary/10"
        onClick={() => onChange([...ranges, ranges.length ? { from: ranges[ranges.length - 1].to, to: ranges[ranges.length - 1].to } : { from: "13:30", to: "17:00" }])}
      >
        <Plus className="size-3" /> {ranges.length ? "Add" : "Add hours"}
      </button>
    </div>
  );
}

/** Admins: when each interviewer takes 1:1s. Automatic bookings only go inside these hours. */
export function WorkingHoursPanel({ hours, interviewers, onSaved }: { hours: WorkingHours; onSaved?: () => void; interviewers: { id: number; name: string; color: string; auto_book: boolean; is_active: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [h, setH] = useState<WorkingHours>(hours);
  const [who, setWho] = useState<number>(interviewers.find((i) => i.auto_book)?.id ?? interviewers[0]?.id ?? 0);
  const [saving, setSaving] = useState(false);
  const [newDate, setNewDate] = useState("");
  const dirty = JSON.stringify(h) !== JSON.stringify(hours);
  const host: HostHours | undefined = h.hosts[String(who)];
  const set = (patch: Partial<HostHours>) => setH((x) => ({ hosts: { ...x.hosts, [String(who)]: { ...x.hosts[String(who)], ...patch } } }));
  const today = useMemo(() => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10), []);

  async function save() {
    for (const [id, hh] of Object.entries(h.hosts)) {
      const all = [...hh.days.flat(), ...hh.breaks, ...Object.values(hh.dates).flat()];
      if (all.some((r) => !r.from || !r.to || r.to <= r.from)) {
        return toast.error("Check the times", { description: `${interviewers.find((i) => String(i.id) === id)?.name ?? "Someone"}: each "to" must be after its "from".` });
      }
    }
    setSaving(true);
    const r = await saveWorkingHours(h);
    setSaving(false);
    if (!r.ok) return toast.error("Not saved", { description: r.error });
    const ds = r.dayschedule;
    if (ds?.failed.length) {
      toast.warning("Saved in the tracker, but Day.Schedule wasn't updated for everyone", { description: ds.failed.join(" · ") });
    } else {
      toast.success("Working hours saved", {
        description: `${ds?.updated.length ? `Day.Schedule updated too (${ds.updated.join(", ")}). ` : ""}The next booking follows them. Checking booked sessions…`,
      });
    }
    start(() => router.refresh());
    onSaved?.();
  }

  const active = interviewers.filter((i) => i.is_active || i.auto_book);
  return (
    <section className="glass rounded-3xl">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 text-left sm:px-5">
        <Clock className="size-4 text-muted-foreground" />
        <span className="font-semibold">Working hours</span>
        <span className="text-xs text-muted-foreground">
          {active
            .filter((i) => i.auto_book)
            .map((i) => {
              const hh = h.hosts[String(i.id)];
              const t = hh ? summary(hoursToday(hh, today)) : "Off";
              return `${i.name} today: ${t}`;
            })
            .join(" · ") || "Nobody gets automatic 1:1s"}
        </span>
        {dirty && <Badge color="#d97706">Unsaved</Badge>}
        <ChevronDown className={cn("ml-auto size-4 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <div className="grid gap-5 border-t border-black/5 px-4 py-4 sm:px-5">
          <p className="text-xs text-muted-foreground">
            New automatic bookings (and Rebook) only go inside these hours, never in a break, and only for interviewers switched on above. Sessions are 10 minutes. A date exception
            replaces that day&apos;s hours (or makes it a day off). Free times for new 1:1s come from these hours (Day.Schedule, while still connected, gets them too), so change hours here, not on Day.Schedule.
          </p>
          <div className="flex flex-wrap gap-1.5">
            {active.map((i) => (
              <button
                key={i.id}
                type="button"
                onClick={() => setWho(i.id)}
                className={cn("rounded-full border px-3 py-1 text-xs font-medium", who === i.id ? "border-primary/30 bg-primary text-white" : "border-black/10 bg-white/60 text-muted-foreground hover:bg-white")}
              >
                {i.name}
                {!i.auto_book && " (no automatic 1:1s)"}
              </button>
            ))}
          </div>

          {host && (
            <>
              <div className="grid gap-2">
                <h3 className="text-sm font-semibold">Every week</h3>
                {ORDER.map((d) => (
                  <div key={d} className="flex flex-wrap items-center gap-3">
                    <span className="w-10 text-sm font-medium">{DAY_NAMES[d]}</span>
                    <RangeEditor ranges={host.days[d] ?? []} onChange={(rs) => set({ days: host.days.map((x, j) => (j === d ? rs : x)) })} />
                  </div>
                ))}
              </div>

              <div className="grid gap-2">
                <h3 className="text-sm font-semibold">Breaks (every day)</h3>
                <RangeEditor ranges={host.breaks} onChange={(rs) => set({ breaks: rs })} emptyLabel="No break" />
              </div>

              <div className="grid gap-2">
                <h3 className="text-sm font-semibold">Date exceptions</h3>
                {Object.keys(host.dates).length === 0 && <p className="text-xs text-muted-foreground">None. Add one for a day off or a day with other hours.</p>}
                {Object.entries(host.dates)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([date, rs]) => (
                    <div key={date} className={cn("flex flex-wrap items-center gap-3", date < today && "opacity-60")}>
                      <span className="w-28 text-sm font-medium tabular-nums">
                        {new Date(`${date}T00:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}
                      </span>
                      <RangeEditor ranges={rs} onChange={(next) => set({ dates: { ...host.dates, [date]: next } })} emptyLabel="Day off" />
                      <button
                        type="button"
                        className="text-xs text-muted-foreground hover:text-red-700"
                        onClick={() => {
                          const next = { ...host.dates };
                          delete next[date];
                          set({ dates: next });
                        }}
                      >
                        Remove exception
                      </button>
                    </div>
                  ))}
                <div className="flex flex-wrap items-center gap-2">
                  <input type="date" min={today} className={cn(timeCls, "w-40")} value={newDate} onChange={(e) => setNewDate(e.target.value)} />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!newDate || newDate in host.dates}
                    onClick={() => {
                      set({ dates: { ...host.dates, [newDate]: [] } });
                      setNewDate("");
                    }}
                  >
                    <Plus /> Day off
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!newDate || newDate in host.dates}
                    onClick={() => {
                      const wd = new Date(`${newDate}T12:00:00+05:30`).getUTCDay();
                      set({ dates: { ...host.dates, [newDate]: (host.days[wd] ?? []).map((r) => ({ ...r })) } });
                      setNewDate("");
                    }}
                  >
                    <Plus /> Other hours
                  </Button>
                </div>
              </div>
            </>
          )}

          <div className="flex items-center gap-2">
            <Button onClick={save} disabled={!dirty || saving || pending}>
              {(saving || pending) && <Loader2 className="animate-spin" />} Save working hours
            </Button>
            {dirty && (
              <button type="button" className="text-xs text-muted-foreground hover:underline" onClick={() => setH(hours)}>
                Undo changes
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function hoursToday(h: HostHours, date: string): Range[] {
  const wd = new Date(`${date}T12:00:00+05:30`).getUTCDay();
  return h.dates[date] ?? h.days[wd] ?? [];
}
