"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Check, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { bulkSchedulePlan, scheduleOneOneNow } from "@/app/(app)/one-one/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { PlanItem } from "@/lib/oneone/schedule";

const IST = "Asia/Kolkata";
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));
const dayKey = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const dayLabel = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(d);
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
  const [fromDay, setFromDay] = useState<string>("");
  const [items, setItems] = useState<PlanItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<Record<string, RowState>>({});
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);

  const key = ids?.join(",") ?? "";
  useEffect(() => {
    setTeam(null);
    setWho(null);
    setFromDay("");
    setState({});
    setFinished(false);
  }, [key]);

  useEffect(() => {
    if (!ids?.length) return;
    let live = true;
    setItems(null);
    setError(null);
    bulkSchedulePlan({ ids, interviewerId: who, fromDay: fromDay || null }).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setTeam(r.team);
      if (who === null && r.interviewerId !== null) setWho(r.interviewerId);
      setItems(r.items);
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, who, fromDay]);

  const days = useMemo(() => Array.from({ length: 21 }, (_, i) => new Date(Date.now() + i * 86_400_000)), []);
  const toBook = (items ?? []).filter((i) => i.start && !i.skip);
  const skipped = (items ?? []).filter((i) => i.skip);
  const whoName = team?.find((t) => t.id === who)?.name ?? "";
  const doneCount = Object.values(state).filter((s) => s.status === "done").length;
  const failCount = Object.values(state).filter((s) => s.status === "failed").length;

  async function run() {
    if (who === null || !toBook.length) return;
    setRunning(true);
    let ok = 0;
    let bad = 0;
    for (const it of toBook) {
      setState((s) => ({ ...s, [it.id]: { status: "booking" } }));
      const r = await scheduleOneOneNow({ candidateId: it.id, interviewerId: who, start: it.start! }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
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
            <label className="grid gap-1 text-xs font-medium">
              Starting
              <select
                className="h-9 w-44 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal"
                value={fromDay}
                onChange={(e) => setFromDay(e.target.value)}
                disabled={running || finished}
              >
                <option value="">Soonest free time</option>
                {days.map((d) => (
                  <option key={dayKey(d)} value={dayKey(d)}>
                    {dayLabel(d)}
                  </option>
                ))}
              </select>
            </label>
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
                  <b>{toBook.length}</b> will be booked with <b>{whoName}</b>, {when(toBook[0].start!)} → {when(toBook[toBook.length - 1].start!)}
                </>
              ) : (
                <>Nobody can be booked.</>
              )}
              {skipped.length ? <span className="text-muted-foreground"> · {skipped.length} skipped</span> : null}
            </p>
            <div className="max-h-[42vh] overflow-y-auto rounded-2xl border border-black/5 bg-white/60">
              <table className="w-full text-sm">
                <tbody>
                  {[...toBook, ...skipped].map((it) => {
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
                        <td className="py-1.5 pr-2 tabular-nums">{it.start && !it.skip ? when(it.start) : <span className="text-muted-foreground">{it.skip}</span>}</td>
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
