"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Loader2, MessageCircle, RotateCcw, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import type { ShortlistTag } from "@/lib/candidates/types";
import { CAMPAIGNS_KEY, campaignFitsRole, campaignForTag, fillParams, planSend, readCampaigns, usableCampaigns, type WhatsAppCampaign } from "@/lib/whatsapp/campaigns";
import { sendWhatsApp, whatsAppSetup, type SendOutcome } from "@/app/(app)/whatsapp/actions";
import { nextTag } from "./tag-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

type Person = { id: string; role: string; name: string; primary_phone: string | null; stage_id: number; stage_name: string; interviewer_name: string | null; tag_id: number | null; tag_name: string | null };
type Loaded = { people: Person[]; campaigns: WhatsAppCampaign[]; keySet: boolean };
type Done = { results: SendOutcome[]; moved: { from: string; to: string; count: number }[]; moveError?: string };

const ROLES = ["ZBM", "HOS"] as const;

const CHUNK = 25;

/**
 * "Send on WhatsApp": sends an AI Sensy campaign to the selected candidates, then moves the ones AI Sensy
 * accepted to the next Shortlisted tag (only when the campaign is linked to their current tag).
 */
export function WhatsAppDialog({
  open,
  onOpenChange,
  selectedIds,
  tags,
  shortlistedStageId,
  isAdmin,
  onSent,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedIds: string[];
  tags: ShortlistTag[];
  shortlistedStageId: number | null;
  isAdmin: boolean;
  onSent: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** The campaign chosen for each role in the selection ("" = don't send to that role). */
  const [campaignByRole, setCampaignByRole] = useState<Record<string, string>>({});
  /** After sending, move everyone AI Sensy accepted one tag on from their own tag (No tag → 72h → 48h → 24h → Hold). */
  const [moveOn, setMoveOn] = useState(true);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [ids, setIds] = useState<string[]>([]);
  const sending = !!progress;
  const busy = useRef(false);

  useEffect(() => {
    if (!open) return;
    setLoaded(null);
    setLoadError(null);
    setDone(null);
    setProgress(null);
    setIds(selectedIds);
    let cancelled = false;
    Promise.all([
      supabase.rpc("candidates_for_export", { p_ids: selectedIds }),
      supabase.from("app_settings").select("value").eq("key", CAMPAIGNS_KEY).maybeSingle(),
      whatsAppSetup(),
    ]).then(([people, settings, setup]) => {
      if (cancelled) return;
      if (people.error) return setLoadError(people.error.message);
      if (!setup.ok) return setLoadError(setup.error);
      const list = (people.data ?? []) as Person[];
      const campaigns = usableCampaigns(readCampaigns(settings.data?.value));
      setLoaded({ people: list, campaigns, keySet: setup.keySet });
      // For each role, pick the campaign linked to the selection's tag group (when that role's people are all
      // in Shortlisted with the same tag), or the only campaign that fits the role.
      const pick: Record<string, string> = {};
      for (const role of ROLES) {
        const mine = list.filter((p) => p.role === role);
        if (!mine.length) continue;
        const groups = new Set(mine.map((p) => (p.stage_id === shortlistedStageId ? (p.tag_name ?? "No tag") : `stage:${p.stage_id}`)));
        const only = groups.size === 1 ? [...groups][0] : undefined;
        const fitting = campaigns.filter((c) => campaignFitsRole(c, role));
        // Linked to the group they're in (as Settings intends), or else to the tag they move to next
        // (a common way to fill in "Send to tag group": 48h message → "48h").
        const groupTagId = only === "No tag" ? null : (tags.find((t) => t.name === only)?.id ?? undefined);
        const after = groupTagId === undefined ? null : nextTag(tags, groupTagId);
        const match =
          only && !only.startsWith("stage:") ? (campaignForTag(campaigns, only, role) ?? (after ? campaignForTag(campaigns, after.name, role) : undefined)) : undefined;
        pick[role] = match?.id ?? (fitting.length === 1 ? fitting[0].id : "");
      }
      setCampaignByRole(pick);
    });
    return () => {
      cancelled = true;
    };
    // The selection is read when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, supabase]);

  const people = useMemo(() => (loaded ? loaded.people.filter((p) => ids.includes(p.id)) : []), [loaded, ids]);
  const plan = useMemo(() => planSend(people), [people]);
  const rolesHere = ROLES.filter((r) => people.some((p) => p.role === r));

  /** One group per role: its campaign, who gets it, and who moves tag afterwards. */
  const groups = rolesHere.map((role) => {
    const campaign = loaded?.campaigns.find((c) => c.id === campaignByRole[role] && campaignFitsRole(c, role));
    const send = plan.send.filter((p) => p.role === role);
    return { role, campaign, send, options: (loaded?.campaigns ?? []).filter((c) => campaignFitsRole(c, role)) };
  });
  /** Where each person goes after a send: the tag after their own (only in Shortlisted; Hold is the last). */
  const moveTo = (p: Person) => (p.stage_id === shortlistedStageId ? nextTag(tags, p.tag_id) : null);
  const moves = new Map<string, { from: string; to: string; count: number }>();
  let stays = 0;
  for (const g of groups) {
    if (!g.campaign) continue;
    for (const p of g.send) {
      const to = moveTo(p);
      if (!to) {
        stays++;
        continue;
      }
      const key = `${p.tag_name ?? "No tag"}→${to.name}`;
      const m = moves.get(key) ?? { from: p.tag_name ?? "No tag", to: to.name, count: 0 };
      m.count++;
      moves.set(key, m);
    }
  }
  const sending_ = groups.filter((g) => g.campaign);
  const toSend = sending_.reduce((n, g) => n + g.send.length, 0);

  async function send() {
    if (!toSend || busy.current) return;
    busy.current = true;
    const batchId = crypto.randomUUID();
    const results: SendOutcome[] = plan.skipped.map((s) => ({ id: s.id, ok: false, error: s.reason === "invalid phone" ? `No valid mobile (${s.detail})` : `Duplicate mobile (${s.detail})` }));
    for (const g of groups) if (!g.campaign) g.send.forEach((p) => results.push({ id: p.id, ok: false, error: `Not sent: no campaign chosen for ${g.role}` }));
    setProgress({ done: 0, total: toSend });
    let stopped: string | null = null;
    let done = 0;
    const moved: Done["moved"] = [];
    let moveError: string | undefined;
    for (const g of sending_) {
      const queue = g.send.map((p) => p.id);
      const mine: SendOutcome[] = [];
      for (let i = 0; i < queue.length; i += CHUNK) {
        const part = queue.slice(i, i + CHUNK);
        if (stopped) {
          part.forEach((id) => mine.push({ id, ok: false, error: "Not sent (stopped after an error)" }));
          continue;
        }
        const r = await sendWhatsApp({ ids: part, campaignId: g.campaign!.id, batchId }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
        if (!r.ok) {
          // The whole call failed (key refused, network): don't try the rest, mark them unsent.
          stopped = r.error;
          part.forEach((id) => mine.push({ id, ok: false, error: r.error }));
        } else mine.push(...r.results);
        done += part.length;
        setProgress({ done, total: toSend });
      }
      results.push(...mine);
    }
    // Move everyone AI Sensy accepted one tag on from their own tag, one call per destination tag.
    if (moveOn) {
      const byTarget = new Map<number, { ids: string[]; to: string; from: Set<string> }>();
      const okIds = new Set(results.filter((r) => r.ok).map((r) => r.id));
      for (const p of people) {
        const to = okIds.has(p.id) ? moveTo(p) : null;
        if (!to) continue;
        const b = byTarget.get(to.id) ?? { ids: [], to: to.name, from: new Set<string>() };
        b.ids.push(p.id);
        b.from.add(p.tag_name ?? "No tag");
        byTarget.set(to.id, b);
      }
      for (const [tagId, b] of byTarget) {
        const { data, error } = await supabase.rpc("set_shortlist_tag", { p_ids: b.ids, p_tag_id: tagId });
        if (error) moveError = error.message;
        else moved.push({ from: [...b.from].join(" / "), to: b.to, count: (data as { changed: number }).changed });
      }
    }
    const sentCount = results.filter((r) => r.ok).length;
    if (stopped) toast.error("Sending stopped", { description: stopped });
    else toast.success(`${sentCount} WhatsApp message${sentCount === 1 ? "" : "s"} sent`);
    setDone({ results, moved, moveError });
    setProgress(null);
    busy.current = false;
    onSent();
  }

  function retryFailed() {
    if (!done) return;
    const again = done.results.filter((r) => !r.ok && !/^No valid mobile|^Duplicate mobile/.test(r.error ?? "")).map((r) => r.id);
    setIds(again);
    setDone(null);
  }

  const failed = done?.results.filter((r) => !r.ok) ?? [];
  const nameOf = (id: string) => loaded?.people.find((p) => p.id === id)?.name ?? "Candidate";
  const retryable = failed.filter((r) => !/^No valid mobile|^Duplicate mobile/.test(r.error ?? ""));
  const example = (g: (typeof groups)[number]) => g.send[0];

  return (
    <Dialog open={open} onOpenChange={(o) => !sending && onOpenChange(o)}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageCircle className="size-5 text-emerald-600" /> Send on WhatsApp
          </DialogTitle>
          <DialogDescription>
            {ids.length.toLocaleString("en-IN")} selected candidate{ids.length === 1 ? "" : "s"}. Sent through your AI Sensy API campaign. Every send is saved on the WhatsApp page and in each candidate&apos;s history.
          </DialogDescription>
        </DialogHeader>

        {loadError && <p className="text-sm text-red-700">Couldn&apos;t prepare the send: {loadError}</p>}
        {!loaded && !loadError && (
          <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Preparing…
          </div>
        )}

        {loaded && !loaded.keySet && !done && (
          <Notice>
            AI Sensy isn&apos;t connected yet: the <b>AISENSY_API_KEY</b> setting is missing in Vercel. {isAdmin ? <>See <Link className="underline" href="/settings?tab=whatsapp">Settings → WhatsApp</Link>.</> : "Ask an admin to set it up."}
          </Notice>
        )}
        {loaded && loaded.keySet && loaded.campaigns.length === 0 && !done && (
          <Notice>
            No campaigns are set up yet. {isAdmin ? <>Add your AI Sensy API campaign names in <Link className="underline" href="/settings?tab=whatsapp">Settings → WhatsApp</Link>.</> : "Ask an admin to add them in Settings → WhatsApp."}
          </Notice>
        )}

        {loaded && loaded.keySet && loaded.campaigns.length > 0 && !done && (
          <>
            {groups.map((g) => (
              <div key={g.role} className="space-y-2">
                <label className="grid gap-1.5 text-sm">
                  <span className="font-medium">
                    {rolesHere.length > 1 ? `${g.role}: campaign` : "Campaign"}{" "}
                    <span className="font-normal text-muted-foreground">
                      ({g.send.length} {g.role} candidate{g.send.length === 1 ? "" : "s"})
                    </span>
                  </span>
                  <select
                    className="h-9 w-full rounded-lg border border-black/10 bg-white/80 px-2 text-sm"
                    value={campaignByRole[g.role] ?? ""}
                    disabled={sending}
                    onChange={(e) => setCampaignByRole((m) => ({ ...m, [g.role]: e.target.value }))}
                  >
                    <option value="">{rolesHere.length > 1 ? `Don't send to ${g.role}` : "Choose…"}</option>
                    {g.options.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label} ({c.campaign}){c.forTag ? ` · for ${c.forTag}` : ""}
                      </option>
                    ))}
                  </select>
                  {g.options.length === 0 && <span className="text-xs text-amber-700">No campaign is set up for {g.role} yet (Settings → WhatsApp).</span>}
                </label>

                {g.campaign && (
                  <div className="space-y-1 rounded-md border bg-muted/40 p-3 text-sm">
                    <p>
                      <b className="text-emerald-700">{g.send.length}</b> will get <b>{g.campaign.label}</b>
                    </p>
                    {example(g) && g.campaign.params.length > 0 && (
                      <p className="text-xs text-muted-foreground">
                        Example for {example(g).name}:{" "}
                        {fillParams(g.campaign.params, example(g)).map((v, i) => (
                          <span key={i}>
                            {i > 0 && ", "}
                            {`{{${i + 1}}}`} = <b className="text-foreground">{v}</b>
                          </span>
                        ))}
                      </p>
                    )}

                  </div>
                )}
              </div>
            ))}

            {toSend > 0 && (moves.size > 0 || stays > 0) && (
              <label className="flex items-start gap-2 rounded-md border p-3 text-sm">
                <input type="checkbox" className="mt-0.5 size-4 accent-[#1f4d36]" checked={moveOn} disabled={sending} onChange={(e) => setMoveOn(e.target.checked)} />
                <span>
                  <b>Move them to the next tag</b> after sending (only those AI Sensy accepts):{" "}
                  {[...moves.values()].map((m, i) => (
                    <span key={i}>
                      {i > 0 && ", "}
                      {m.from} → <b>{m.to}</b> ({m.count})
                    </span>
                  ))}
                  {stays > 0 && <span className="text-muted-foreground">{moves.size ? "; " : ""}{stays} stay (Hold or not in Shortlisted)</span>}
                </span>
              </label>
            )}

            {plan.skipped.length > 0 && (
              <details className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm">
                <summary className="cursor-pointer font-medium text-amber-800">{plan.skipped.length} skipped</summary>
                <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto pl-4 text-xs">
                  {plan.skipped.map((s) => (
                    <li key={s.id}>{s.name} <span className="text-muted-foreground">({s.reason}: {s.detail})</span></li>
                  ))}
                </ul>
              </details>
            )}

            {progress && (
              <div className="space-y-1">
                <div className="h-2 overflow-hidden rounded-full bg-muted">
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
                </div>
                <p className="text-xs text-muted-foreground">Sending… {progress.done} of {progress.total}. Keep this window open.</p>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" disabled={sending} onClick={() => onOpenChange(false)}>Cancel</Button>
              <Button onClick={send} disabled={sending || toSend === 0} className="bg-emerald-700 hover:bg-emerald-800">
                {sending ? <Loader2 className="animate-spin" /> : <Send />}
                Send to {toSend}
              </Button>
            </DialogFooter>
          </>
        )}

        {done && (
          <>
            <div className="flex items-start gap-3 rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm">
              <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
              <div className="space-y-0.5">
                <p className="font-medium">
                  {done.results.filter((r) => r.ok).length} sent{failed.length > 0 && <span className="text-red-700"> · {failed.length} not sent</span>}
                </p>
                {done.moved.map((m) => (
                  <p key={m.to} className="text-muted-foreground">
                    {m.count} moved from {m.from} to {m.to}.
                  </p>
                ))}
                {done.moveError && <p className="text-red-700">Messages were sent, but the tags couldn&apos;t be moved: {done.moveError}. Use Tag… to move them.</p>}
                <p className="text-muted-foreground">Saved on the WhatsApp page. Replies arrive in AI Sensy&apos;s inbox.</p>
              </div>
            </div>
            {failed.length > 0 && (
              <details className="rounded-md border border-red-200 bg-red-50 p-2 text-sm" open={failed.length <= 6}>
                <summary className="cursor-pointer font-medium text-red-800">{failed.length} not sent</summary>
                <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto pl-4 text-xs">
                  {failed.map((r) => (
                    <li key={r.id} className="flex gap-1">
                      <XCircle className="mt-0.5 size-3 shrink-0 text-red-600" /> {nameOf(r.id)} <span className="text-muted-foreground">: {r.error}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <DialogFooter>
              <Button variant="outline" asChild>
                <Link href="/whatsapp">Open WhatsApp page</Link>
              </Button>
              {retryable.length > 0 && (
                <Button variant="outline" onClick={retryFailed}>
                  <RotateCcw /> Retry {retryable.length} failed
                </Button>
              )}
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn("flex gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900")}>
      <AlertTriangle className="size-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}
