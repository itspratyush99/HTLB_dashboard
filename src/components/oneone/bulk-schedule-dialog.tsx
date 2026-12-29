"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { bulkSchedulePlan, scheduleOneOneNow } from "@/app/(app)/one-one/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PlanItem } from "@/lib/oneone/schedule";
import { planTimes } from "@/lib/oneone/schedule-plan";
import { cn } from "@/lib/utils";

const IST = "Asia/Kolkata";
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toUpperCase();
const KIND: Record<string, string> = { aligned: "1:1 aligned", rescheduled: "Rescheduled", rebooked: "Rebooked (after no-show)" };

type RowState = { status: "idle" | "booking" | "done" | "failed"; note?: string };

/**
 * Admins: book 1:1s for everyone selected with one interviewer. Each person takes the interviewer's next
 * free time, back to back; a Zoom meeting is made for each, it shows on the interviewer's 1:1 tab, the
 * person moves to 1:1 Aligned with them, and the WhatsApp goes out (rebooked after a no-show,
 * rescheduled after any other 1:1, aligned for a first 1:1).
 */
export function BulkScheduleDialog({ ids, onClose, onDone }: { ids: string[] | null; onClose: () => void; onDone: () => void }) {
  const [team, setTeam] = useState<{ id: number; name: string }[] | null>(null);
  const [who, setWho] = useState<number | null>(null);
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [free, setFree] = useState<string[]>([]);
  const [minutes, setMinutes] = useState(10);
  const [day, setDay] = useState<string | null>(null);
  const [startFrom, setStartFrom] = useState<string | null>(null);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  const key = ids?.join(",") ?? "";
  useEffect(() => {
    setTeam(null);
    setWho(null);
    setState({});
    setFinished(false);
  }, [key]);

  useEffect(() => {
    if (!ids?.length) return;
    let live = true;
    setItems(null);
    setError(null);
    setPicked({});
    setStartFrom(null);
    setDay(null);
    bulkSchedulePlan({ ids, interviewerId: who }).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setTeam(r.team);
      if (who === null && r.interviewerId !== null) setWho(r.interviewerId);
      setItems(r.items);
      setFree(r.free);
      setMinutes(r.minutes);
      setDay(r.free[0] ? dayKey(r.free[0]) : null);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, who]);

  // Days with free time (and how many), the free times of the chosen day, and who gets which time.
  const days = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of free) m.set(dayKey(t), [...(m.get(dayKey(t)) ?? []), t]);
    return [...m.entries()];
  }, [free]);
  const dayTimes = days.find(([k]) => k === day)?.[1] ?? [];
  const eligible = useMemo(() => (items ?? []).filter((i) => !i.skip), [items]);
  const from = startFrom ?? dayTimes[0] ?? null;
  const times = useMemo(() => planTimes(free, eligible.map((i) => i.id), minutes, from, picked), [free, eligible, minutes, from, picked]);
  const toBook = eligible.filter((i) => times[i.id]).map((i) => ({ ...i, start: times[i.id]! }));
  const noTime = eligible.filter((i) => !times[i.id]).map((i) => ({ ...i, skip: "No free time left" }));
  const skipped = [...(items ?? []).filter((i) => i.skip), ...noTime];
  const usedBy = new Map(toBook.map((i) => [i.start, i.name]));
  const sorted = [...toBook].sort((a, b) => a.start.localeCompare(b.start));
  const whoName = team?.find((t) => t.id === who)?.name ?? "";
  const doneCount = Object.values(state).filter((s) => s.status === "done").length;
  const failCount = Object.values(state).filter((s) => s.status === "failed").length;

  async function run() {
    if (who === null || !toBook.length) return;
    setRunning(true);
    let ok = 0;
    let bad = 0;
    for (const it of sorted) {
      setState((s) => ({ ...s, [it.id]: { status: "booking" } }));
      const r = await scheduleOneOneNow({ candidateId: it.id, interviewerId: who, start: it.start }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
      if (r.ok) {
        ok++;
        const wa = r.whatsapp.sent ? "WhatsApp sent" : r.whatsapp.failed ? "WhatsApp failed" : "WhatsApp queued (9 am–9 pm)";
        setState((s) => ({ ...s, [it.id]: { status: "done", note: wa } }));
      } else {
        bad++;
        setState((s) => ({ ...s, [it.id]: { status: "failed", note: r.error } }));
      }
    }
    setRunning(false);
    setFinished(true);
    if (ok) toast.success(`${ok} 1:1${ok === 1 ? "" : "s"} booked with ${whoName}`, { description: bad ? `${bad} failed: see the list.` : "They're on the 1:1 tab and in Zoom." });
    else toast.error("Nothing was booked", { description: "See the reasons in the list." });
    onDone();
  }

  return (
    <Dialog open={!!ids?.length} onOpenChange={(o) => !o && !running && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>Schedule 1:1s for {ids?.length ?? 0} selected</DialogTitle>
          <DialogDescription>
            Each person gets the interviewer&apos;s next free time, back to back. A Zoom meeting is made for each, it shows on the interviewer&apos;s 1:1 tab, they move to
            1:1 Aligned, and the WhatsApp with the Zoom link goes out: <b>Rebooked</b> after a no-show, <b>Rescheduled</b> after any other 1:1, <b>1:1 aligned</b> for a first one.
          </DialogDescription>
        </DialogHeader>

        {team && (
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1 text-xs font-medium">
              Interviewer
              {team.length ? (
                <select
                  className="h-9 w-44 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal"
                  value={who ?? ""}
                  onChange={(e) => setWho(Number(e.target.value))}
                  disabled={running || finished}
                >
                  {team.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="font-normal text-muted-foreground">Nobody has Zoom attached yet (Settings → Zoom).</span>
              )}
            </label>

          </div>
        )}

        {items && !error && days.length > 0 && !finished && (
          <div className="grid gap-2">
            <div className="flex flex-wrap gap-1.5">
              {days.slice(0, 21).map(([k, list]) => (
                <button
                  key={k}
                  type="button"
                  disabled={running}
                  onClick={() => {
                    setDay(k);
                    setStartFrom(null);
                    setPicked({});
                  }}
                  className={cn("rounded-full border px-3 py-1 text-xs font-medium", day === k ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/70 hover:bg-white")}
                >
                  {dayLabel(list[0])} <span className="opacity-70">· {list.length}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              All of {whoName}&apos;s free times on {day ? dayLabel(dayTimes[0] ?? `${day}T12:00:00+05:30`) : "this day"}. Click the time to start from; people are booked back to back
              from there. Change any one person&apos;s time in the list.
            </p>
            <div className="grid max-h-40 grid-cols-4 gap-1.5 overflow-y-auto sm:grid-cols-6">
              {dayTimes.map((t) => {
                const who = usedBy.get(t);
                return (
                  <button
                    key={t}
                    type="button"
                    disabled={running}
                    title={who ? `${who}` : "Start from here"}
                    onClick={() => {
                      setStartFrom(t);
                      setPicked({});
                    }}
                    className={cn(
                      "rounded-xl border px-2 py-1.5 text-xs tabular-nums",
                      t === from ? "border-primary bg-primary text-primary-foreground" : who ? "border-primary/30 bg-primary/10 text-primary" : "border-black/10 bg-white/70 hover:bg-white",
                    )}
                  >
                    {timeLabel(t)}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {error ? (
          <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>
        ) : !items ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Finding {whoName ? `${whoName}'s` : "the"} free times…
          </p>
        ) : (
          <>
            <p className="text-sm">
              {toBook.length ? (
                <>
                  <b>{toBook.length}</b> will be booked with <b>{whoName}</b>, {when(sorted[0].start)}
                  {sorted.length > 1 ? <> → {when(sorted[sorted.length - 1].start)}</> : null}
                </>
              ) : (
                <>Nobody can be booked.</>
              )}
              {skipped.length ? <span className="text-muted-foreground"> · {skipped.length} skipped</span> : null}
            </p>
            <div className="max-h-[42vh] overflow-y-auto rounded-2xl border border-black/5 bg-white/60">
              <table className="w-full text-sm">
                <tbody>
                  {[...sorted, ...skipped].map((it) => {
                    const st = state[it.id];
                    return (
                      <tr key={it.id} className="border-b border-black/5 last:border-0">
                        <td className="w-6 py-1.5 pl-3">
                          {st?.status === "booking" ? (
                            <Loader2 className="size-4 animate-spin text-muted-foreground" />
                          ) : st?.status === "done" ? (
                            <Check className="size-4 text-emerald-700" />
                          ) : st?.status === "failed" || it.skip ? (
                            <X className="size-4 text-red-600" />
                          ) : null}
                        </td>
                        <td className="py-1.5 pr-2 font-medium">
                          {it.name} <span className="text-xs font-normal text-muted-foreground">{it.role}</span>
                        </td>
                        <td className="py-1.5 pr-2 tabular-nums">
                          {it.start && !it.skip ? (
                            st || finished ? (
                              when(it.start)
                            ) : (
                              <select
                                className="h-8 rounded-lg border border-black/10 bg-white/80 px-1.5 text-sm"
                                value={it.start}
                                disabled={running}
                                onChange={(e) => setPicked((p) => ({ ...p, [it.id]: e.target.value }))}
                              >
                                {[...new Set([it.start, ...dayTimes])]
                                  .filter((t) => t === it.start || !sorted.some((o) => o.id !== it.id && Math.abs(Date.parse(o.start) - Date.parse(t)) < minutes * 60_000))
                                  .sort()
                                  .map((t) => (
                                    <option key={t} value={t}>
                                      {when(t)}
                                    </option>
                                  ))}
                              </select>
                            )
                          ) : (
                            <span className="text-muted-foreground">{it.skip}</span>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 text-xs text-muted-foreground">
                          {st?.note ? <span className={st.status === "failed" ? "text-red-700" : ""}>{st.note}</span> : it.kind && !it.skip ? KIND[it.kind] : ""}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}

        <DialogFooter>
          {running ? (
            <p className="mr-auto flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Booking {doneCount + failCount + 1} of {toBook.length}… keep this open
            </p>
          ) : finished ? (
            <p className="mr-auto text-sm">
              {doneCount} booked{failCount ? `, ${failCount} failed` : ""}.
            </p>
          ) : null}
          <Button variant="ghost" onClick={onClose} disabled={running}>
            {finished ? "Close" : "Cancel"}
          </Button>
          {!finished && (
            <Button onClick={run} disabled={running || !toBook.length || who === null}>
              {running ? <Loader2 className="animate-spin" /> : <CalendarPlus />} Book {toBook.length} with {whoName || "…"} & send WhatsApp
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
