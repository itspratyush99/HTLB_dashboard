"use client";

import { forwardRef, useImperativeHandle, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarSync, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { moveOutsideSessions, previewRealign } from "@/app/(app)/one-one/actions";
import type { RealignItem } from "@/lib/oneone/realign";
import { Button } from "@/components/ui/button";

const fmt = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

export interface RealignHandle {
  check: () => void;
}

/**
 * Admins: booked sessions that fall outside the working hours (e.g. after the hours change).
 * Shows each one with its new time; "Move" reschedules them on Day.Schedule (which emails the person)
 * and sends the 1:1 WhatsApp again with the new time.
 */
export const RealignPanel = forwardRef<RealignHandle, { outsideCount: number }>(function RealignPanel({ outsideCount }, ref) {
  const router = useRouter();
  const [, start] = useTransition();
  const [items, setItems] = useState<RealignItem[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [moving, setMoving] = useState(false);

  async function check() {
    setChecking(true);
    const r = await previewRealign();
    setChecking(false);
    if (!r.ok) return toast.error("Couldn't check sessions", { description: r.error });
    setItems(r.items);
  }
  useImperativeHandle(ref, () => ({ check }));

  async function move() {
    if (!items) return;
    const ids = items.filter((i) => i.to).map((i) => i.sessionId);
    if (!ids.length) return;
    setMoving(true);
    let left = ids;
    let moved = 0;
    const failed: string[] = [];
    let wa = { sent: 0, held: undefined as string | undefined };
    // Big lists are done in a few rounds (each round stops before the server's time limit).
    for (let round = 0; round < 6 && left.length; round++) {
      const r = await moveOutsideSessions({ ids: left });
      if (!r.ok) {
        failed.push(r.error);
        break;
      }
      moved += r.result.moved.length;
      failed.push(...r.result.failed.map((f) => `${f.name}: ${f.error}`));
      wa = { sent: wa.sent + r.result.whatsapp.sent, held: r.result.whatsapp.held };
      const done = new Set([...r.result.moved.map((m) => m.id), ...r.result.failed.map((f) => f.id)]);
      left = r.result.more ? left.filter((id) => !done.has(id)) : [];
    }
    setMoving(false);
    (failed.length ? toast.error : toast.success)(`${moved} session${moved === 1 ? "" : "s"} moved`, {
      description: [
        moved ? "Day.Schedule emailed the new times." : "Nothing was changed.",
        wa.sent ? `${wa.sent} WhatsApp sent with the new time.` : wa.held ? `WhatsApp: ${wa.held}` : null,
        failed.length ? `Not moved: ${failed.slice(0, 3).join(" · ")}` : null,
      ]
        .filter(Boolean)
        .join(" "),
    });
    setItems(null);
    start(() => router.refresh());
  }

  if (!items && outsideCount === 0 && !checking) {
    return (
      <div className="flex flex-wrap items-center gap-2 px-1 text-xs text-muted-foreground">
        <CalendarSync className="size-3.5" />
        Every booked session fits the working hours.
        <button type="button" className="font-medium text-primary underline-offset-2 hover:underline" onClick={check}>
          Check again
        </button>
      </div>
    );
  }

  const movable = items?.filter((i) => i.to) ?? [];
  const stuck = items?.filter((i) => !i.to) ?? [];
  return (
    <section className="glass rounded-3xl border border-red-300/50 px-4 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <CalendarSync className="size-4 text-red-700" />
        <span className="font-semibold">Sessions outside working hours</span>
        <span className="text-xs text-muted-foreground">
          {items ? `${items.length} found` : `${outsideCount} on this page`} · each moves to the same interviewer&apos;s next free time; Day.Schedule emails them and the WhatsApp goes again
        </span>
        <div className="ml-auto flex gap-2">
          {!items && (
            <Button size="sm" variant="outline" onClick={check} disabled={checking}>
              {checking ? <Loader2 className="animate-spin" /> : null} See new times
            </Button>
          )}
          {items && movable.length > 0 && (
            <Button size="sm" onClick={move} disabled={moving}>
              {moving ? <Loader2 className="animate-spin" /> : null} Move {movable.length} session{movable.length === 1 ? "" : "s"}
            </Button>
          )}
          {items && (
            <Button size="sm" variant="ghost" onClick={() => setItems(null)} disabled={moving}>
              Close
            </Button>
          )}
        </div>
      </div>
      {items && items.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Nothing to move: every booked session fits the hours.</p>}
      {items && items.length > 0 && (
        <ul className="mt-3 grid max-h-80 gap-1 overflow-y-auto pr-1 text-sm">
          {[...movable, ...stuck].map((i) => (
            <li key={i.sessionId} className="flex flex-wrap items-center gap-x-2 rounded-xl bg-white/50 px-3 py-1.5">
              <span className="min-w-[10rem] font-medium">{i.name}</span>
              <span className="text-xs text-muted-foreground">
                {i.role} · {i.interviewer}
              </span>
              <span className="ml-auto inline-flex items-center gap-1.5 tabular-nums">
                <span className="text-red-700 line-through decoration-red-300">{fmt(i.from)}</span>
                <ArrowRight className="size-3.5 text-muted-foreground" />
                {i.to ? <span className="font-medium">{fmt(i.to)}</span> : <span className="text-amber-700">No free time in 3 weeks</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
