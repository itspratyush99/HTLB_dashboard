"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { rescheduleOptions, rescheduleSession } from "@/app/(app)/one-one/actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const IST = "Asia/Kolkata";
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toUpperCase();
const whenLabel = (iso: string) => `${dayLabel(iso)}, ${timeLabel(iso)}`;

/**
 * Pick a new time for one session. Only times that are free for the interviewer and inside the
 * interviewer's working hours are offered, so the move can't be refused. The first one is the
 * next free time.
 */
export function RescheduleDialog({
  session,
  onClose,
  onDone,
}: {
  session: { id: string; candidate_name: string; start_at: string; interviewer: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [times, setTimes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Admins: who takes the session (null = the same interviewer).
  const [who, setWho] = useState<number | null>(null);
  const [team, setTeam] = useState<{ id: number; name: string; zoom: boolean }[] | null>(null);
  const [current, setCurrent] = useState<number | null>(null);

  const sid = session?.id ?? null;
  useEffect(() => {
    setWho(null);
    setTeam(null);
    setCurrent(null);
  }, [sid]);
  useEffect(() => {
    if (!sid) return;
    let live = true;
    setTimes(null);
    setError(null);
    setPick(null);
    setDay(null);
    rescheduleOptions({ sessionId: sid, interviewerId: who }).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      if (r.team) setTeam(r.team);
      if (who === null) setCurrent(r.interviewerId);
      setTimes(r.times);
      setPick(r.times[0] ?? null);
      setDay(r.times[0] ? dayKey(r.times[0]) : null);
    });
    return () => {
      live = false;
    };
  }, [sid, who]);

  const other = who !== null && who !== current;
  const whoName = other ? team?.find((t) => t.id === who)?.name ?? "" : session?.interviewer ?? "";

  const days = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const t of times ?? []) m.set(dayKey(t), [...(m.get(dayKey(t)) ?? []), t]);
    return [...m.entries()];
  }, [times]);

  async function confirm() {
    if (!session || !pick) return;
    setSaving(true);
    const r = await rescheduleSession({ sessionId: session.id, start: pick, interviewerId: other ? who : null });
    setSaving(false);
    if (!r.ok) return toast.error("Not rescheduled", { description: r.error });
    const wa = r.whatsapp.sent ? "The rescheduled WhatsApp was sent." : r.whatsapp.failed ? "The WhatsApp failed: see the message icon." : r.whatsapp.held ? `WhatsApp: ${r.whatsapp.held}` : "The WhatsApp goes out shortly.";
    toast.success(`${session.candidate_name} moved to ${whenLabel(r.at)}${other ? ` with ${whoName}` : ""}`, {
      description: `${other ? `A new meeting in ${whoName}'s Zoom (new link); the old one was removed.` : "New time; the WhatsApp carries the Zoom link."} ${wa}`,
    });
    onDone();
  }

  return (
    <Dialog open={!!session} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Reschedule {session?.candidate_name}</DialogTitle>
          <DialogDescription>
            Now {session ? whenLabel(session.start_at) : ""} with {session?.interviewer}. The same meeting moves (same Zoom link), the old time is freed, and the
            person gets the &quot;rescheduled&quot; WhatsApp with the new time.
          </DialogDescription>
        </DialogHeader>

        {team && team.length > 1 && (
          <label className="grid gap-1 text-xs font-medium">
            With
            <select
              className="h-9 w-full max-w-xs rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal"
              value={who ?? current ?? ""}
              onChange={(e) => setWho(Number(e.target.value) === current ? null : Number(e.target.value))}
              disabled={saving}
            >
              {team.map((t) => (
                <option key={t.id} value={t.id} disabled={t.id !== current && !t.zoom}>
                  {t.name}
                  {t.id === current ? " (now)" : !t.zoom ? " (no Zoom attached)" : ""}
                </option>
              ))}
            </select>
            {other && <span className="font-normal text-muted-foreground">A new meeting is made in {whoName}&apos;s Zoom (new link) and the old one is removed.</span>}
          </label>
        )}
        {error ? (
          <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>
        ) : !times ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Finding free times…
          </p>
        ) : !times.length ? (
          <p className="text-sm text-muted-foreground">No free time for {whoName} inside the working hours in the next 2 weeks.</p>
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
            {pick === times[0] && <p className="text-xs text-muted-foreground">This is the next free time.</p>}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={confirm} disabled={!pick || saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CalendarClock />} {pick ? `Move to ${whenLabel(pick)}${other ? ` with ${whoName}` : ""}` : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
