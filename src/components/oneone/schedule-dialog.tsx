"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { scheduleOneOneNow, scheduleOptions } from "@/app/(app)/one-one/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const IST = "Asia/Kolkata";
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toUpperCase();
const whenLabel = (iso: string) => `${dayLabel(iso)}, ${timeLabel(iso)}`;

/**
 * Admins: book a 1:1 for one candidate, whatever stage they're in. Pick the interviewer (anyone with
 * Zoom attached), see their free times inside the working hours, pick one.
 */
export function ScheduleDialog({
  candidate,
  onClose,
  onDone,
}: {
  candidate: { id: string; name: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [team, setTeam] = useState<{ id: number; name: string }[] | null>(null);
  const [who, setWho] = useState<number | null>(null);
  const [times, setTimes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cid = candidate?.id ?? null;
  useEffect(() => {
    setTeam(null);
    setWho(null);
  }, [cid]);
  useEffect(() => {
    if (!cid) return;
    let live = true;
    setTimes(null);
    setError(null);
    setPick(null);
    setDay(null);
    scheduleOptions({ candidateId: cid, interviewerId: who }).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setTeam(r.team);
      if (who === null && r.interviewerId !== null) setWho(r.interviewerId);
      setTimes(r.times);
      setPick(r.times[0] ?? null);
      setDay(r.times[0] ? dayKey(r.times[0]) : null);
    });
    return () => {
      live = false;
    };
  }, [cid, who]);

  const days = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of times ?? []) m.set(dayKey(t), [...(m.get(dayKey(t)) ?? []), t]);
    return [...m.entries()];
  }, [times]);
  const whoName = team?.find((t) => t.id === who)?.name ?? "";

  async function confirm() {
    if (!candidate || !pick || who === null) return;
    setSaving(true);
    const r = await scheduleOneOneNow({ candidateId: candidate.id, interviewerId: who, start: pick });
    setSaving(false);
    if (!r.ok) return toast.error("1:1 not scheduled", { description: r.error });
    const wa = r.whatsapp.sent ? "The WhatsApp with the Zoom link was sent." : r.whatsapp.held ? `WhatsApp: ${r.whatsapp.held}` : r.whatsapp.failed ? "The WhatsApp failed: see the 1:1 tab." : "The WhatsApp goes out shortly.";
    toast.success(`1:1 scheduled: ${candidate.name}`, { description: `${whenLabel(r.at)} with ${r.interviewer}. It's on ${r.interviewer}'s 1:1 tab and in their Zoom. ${wa}` });
    onDone();
  }

  return (
    <Dialog open={!!candidate} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Schedule a 1:1 for {candidate?.name}</DialogTitle>
          <DialogDescription>
            Any stage. A meeting is made in the interviewer&apos;s Zoom, it shows on their 1:1 tab, the candidate moves to 1:1 Aligned with them, and the 1:1 WhatsApp
            with the Zoom link goes out.
          </DialogDescription>
        </DialogHeader>

        {team && (
          <label className="grid gap-1 text-xs font-medium">
            Interviewer
            {team.length ? (
              <select
                className="h-9 w-full max-w-xs rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal"
                value={who ?? ""}
                onChange={(e) => setWho(Number(e.target.value))}
                disabled={saving}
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
        )}

        {error ? (
          <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>
        ) : !times ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Finding free times…
          </p>
        ) : !times.length ? (
          team?.length ? <p className="text-sm text-muted-foreground">No free time for {whoName} inside the working hours in the next 2 weeks.</p> : null
        ) : (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-1.5">
              {days.map(([k, list]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setDay(k)}
                  className={cn("rounded-full border px-3 py-1 text-xs font-medium", day === k ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/70 hover:bg-white")}
                >
                  {dayLabel(list[0])} <span className="opacity-70">· {list.length}</span>
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
              {(days.find(([k]) => k === day)?.[1] ?? []).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setPick(t)}
                  className={cn("rounded-xl border px-2 py-1.5 text-sm tabular-nums", pick === t ? "border-primary bg-primary/10 font-semibold text-primary" : "border-black/10 bg-white/70 hover:bg-white")}
                >
                  {timeLabel(t)}
                </button>
              ))}
            </div>
            {pick === times[0] && <p className="text-xs text-muted-foreground">This is {whoName}&apos;s next free time.</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!pick || who === null || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CalendarPlus />} {pick ? `Schedule ${whenLabel(pick)} with ${whoName}` : "Schedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
