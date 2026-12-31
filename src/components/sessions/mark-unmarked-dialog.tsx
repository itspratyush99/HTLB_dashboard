"use client";

import { useEffect, useMemo, useState } from "react";
import { Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { listUnmarked, markSessions, type Unmarked } from "@/app/(app)/sessions/mark-actions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Outcome = "selected" | "rejected" | "no_show";
const OUT: { key: Outcome; label: string; on: string }[] = [
  { key: "selected", label: "Selected", on: "bg-emerald-600 text-white border-emerald-600" },
  { key: "rejected", label: "Rejected", on: "bg-red-600 text-white border-red-600" },
  { key: "no_show", label: "No-show", on: "bg-slate-600 text-white border-slate-600" },
];
const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/**
 * Mark past 1:1s that nobody marked, many at once. "Fill from current stage" pre-picks the likely
 * result from where each person is now (LOI Sent / Selected → Selected, Rejected → Rejected,
 * No-show or a later 1:1 → No-show); check, change any, then Save.
 */
export function MarkUnmarkedDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone?: () => void }) {
  const [items, setItems] = useState<Unmarked[] | null>(null);
  const [ivs, setIvs] = useState<{ id: number; name: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState<string>("all");
  const [q, setQ] = useState("");
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [pick, setPick] = useState<Record<string, Outcome>>({});
  const [saving, setSaving] = useState(false);

  const load = () => {
    setItems(null);
    setError(null);
    listUnmarked().then((r) => {
      if (!r.ok) return setError(r.error);
      setItems(r.items);
      setIvs(r.interviewers);
    });
  };
  useEffect(() => {
    if (open) {
      setPick({});
      setTicked(new Set());
      load();
    }
  }, [open]);

  const ivName = (id: number | null) => ivs.find((i) => i.id === id)?.name ?? "—";
  const shown = useMemo(
    () => (items ?? []).filter((i) => (who === "all" || String(i.interviewer_id) === who) && (!q || i.name.toLowerCase().includes(q.toLowerCase()))),
    [items, who, q],
  );
  const picked = Object.keys(pick).length;
  const allTicked = shown.length > 0 && shown.every((i) => ticked.has(i.id));

  const fill = () => {
    const next = { ...pick };
    let n = 0;
    for (const i of shown)
      if (i.suggest) {
        next[i.id] = i.suggest;
        n++;
      }
    setPick(next);
    toast.message(`${n} pre-picked from where each person is now`, { description: n < shown.length ? `${shown.length - n} ${shown.length - n === 1 ? "has" : "have"} no clear answer: pick ${shown.length - n === 1 ? "it" : "those"} yourself.` : "Check them, then Save." });
  };
  const markTicked = (o: Outcome) => {
    const next = { ...pick };
    for (const id of ticked) next[id] = o;
    setPick(next);
  };

  async function save() {
    const list = Object.entries(pick).map(([id, outcome]) => ({ id, outcome }));
    if (!list.length) return;
    setSaving(true);
    let saved = 0;
    let moved = 0;
    const fails: string[] = [];
    for (let i = 0; i < list.length; i += 100) {
      const r = await markSessions({ items: list.slice(i, i + 100) });
      if (!r.ok) {
        fails.push(r.error);
        break;
      }
      saved += r.saved;
      moved += r.moved;
      fails.push(...r.failed.map((f) => f.error));
    }
    setSaving(false);
    if (saved) toast.success(`${saved} session${saved === 1 ? "" : "s"} marked`, { description: `${moved} candidate${moved === 1 ? "" : "s"} still in 1:1 Aligned moved to their result; the others kept their stage.${fails.length ? ` ${fails.length} failed: ${fails[0]}` : ""}` });
    else toast.error("Nothing was saved", { description: fails[0] });
    setPick({});
    setTicked(new Set());
    load();
    onDone?.();
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && !saving && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-hidden">
        <DialogHeader>
          <DialogTitle>Mark past 1:1s {items ? `· ${items.length} not marked` : ""}</DialogTitle>
          <DialogDescription>
            Pick Selected, Rejected or No-show for each, or tick several and mark them together. <b>Fill from current stage</b> pre-picks the likely result. Candidates only move stage
            if they are still in 1:1 Aligned, so nobody at LOI Sent or later is pulled back.
          </DialogDescription>
        </DialogHeader>

        {error ? (
          <p className="rounded-2xl bg-red-50 p-3 text-sm text-red-800">{error}</p>
        ) : !items ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Loading…
          </p>
        ) : !items.length ? (
          <p className="text-sm text-muted-foreground">Every past 1:1 is marked. 🎉</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {ivs.length > 1 && (
                <select className="h-9 rounded-lg border border-black/10 bg-white/80 px-2 text-sm" value={who} onChange={(e) => setWho(e.target.value)}>
                  <option value="all">All interviewers</option>
                  {ivs.map((i) => (
                    <option key={i.id} value={String(i.id)}>
                      {i.name} ({items.filter((x) => x.interviewer_id === i.id).length})
                    </option>
                  ))}
                </select>
              )}
              <input className="h-9 w-48 rounded-lg border border-black/10 bg-white/80 px-2 text-sm" placeholder="Search name" value={q} onChange={(e) => setQ(e.target.value)} />
              <Button size="sm" variant="outline" onClick={fill}>
                <Wand2 /> Fill from current stage
              </Button>
              {ticked.size > 0 && (
                <span className="flex items-center gap-1 text-xs">
                  {ticked.size} ticked → mark as
                  {OUT.map((o) => (
                    <button key={o.key} type="button" onClick={() => markTicked(o.key)} className="rounded-full border border-black/10 bg-white/80 px-2 py-0.5 hover:bg-white">
                      {o.label}
                    </button>
                  ))}
                </span>
              )}
            </div>
            <div className="max-h-[52vh] overflow-y-auto rounded-2xl border border-black/5 bg-white/60">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-white/95 text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="w-8 py-2 pl-3">
                      <input
                        type="checkbox"
                        checked={allTicked}
                        onChange={() => setTicked(allTicked ? new Set() : new Set(shown.map((i) => i.id)))}
                        aria-label="Tick all shown"
                      />
                    </th>
                    <th className="py-2 pr-2 font-medium">Name</th>
                    <th className="py-2 pr-2 font-medium">1:1</th>
                    <th className="py-2 pr-2 font-medium">Now</th>
                    <th className="py-2 pr-3 font-medium">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.slice(0, 600).map((i) => (
                    <tr key={i.id} className="border-t border-black/5">
                      <td className="py-1.5 pl-3">
                        <input
                          type="checkbox"
                          checked={ticked.has(i.id)}
                          onChange={() =>
                            setTicked((t) => {
                              const n = new Set(t);
                              if (n.has(i.id)) n.delete(i.id);
                              else n.add(i.id);
                              return n;
                            })
                          }
                        />
                      </td>
                      <td className="py-1.5 pr-2 font-medium">
                        {i.name} <span className="text-xs font-normal text-muted-foreground">{i.role}</span>
                      </td>
                      <td className="whitespace-nowrap py-1.5 pr-2 tabular-nums">
                        {when(i.start_at)} <span className="text-muted-foreground">· {ivName(i.interviewer_id)}</span>
                      </td>
                      <td className="py-1.5 pr-2">
                        {i.stage && (
                          <span className="rounded-full px-2 py-0.5 text-xs" style={{ background: `${i.stageColor}22`, color: i.stageColor }}>
                            {i.stage}
                          </span>
                        )}
                        {i.hasLater && <span className="ml-1 text-xs text-muted-foreground">· had a later 1:1</span>}
                      </td>
                      <td className="py-1.5 pr-3">
                        <div className="flex gap-1">
                          {OUT.map((o) => (
                            <button
                              key={o.key}
                              type="button"
                              onClick={() =>
                                setPick((p) => {
                                  const n = { ...p };
                                  if (n[i.id] === o.key) delete n[i.id];
                                  else n[i.id] = o.key;
                                  return n;
                                })
                              }
                              className={cn("rounded-full border px-2 py-0.5 text-xs", pick[i.id] === o.key ? o.on : "border-black/10 bg-white/70 hover:bg-white", i.suggest === o.key && pick[i.id] !== o.key && "border-dashed border-black/30")}
                              title={i.suggest === o.key ? "Suggested from where they are now" : undefined}
                            >
                              {o.label}
                            </button>
                          ))}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length > 600 && <p className="p-3 text-xs text-muted-foreground">Showing the newest 600 of {shown.length}. Save these, the rest show next.</p>}
            </div>
          </>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={saving}>
            Close
          </Button>
          <Button onClick={save} disabled={!picked || saving}>
            {saving && <Loader2 className="animate-spin" />} Save {picked || ""} result{picked === 1 ? "" : "s"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
