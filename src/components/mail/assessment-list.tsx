"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, Mail, Send, XCircle } from "lucide-react";
import { sendAssessment, type AssessmentInput } from "@/app/(app)/mail/assessment-actions";
import type { Role } from "@/lib/candidates/types";
import { ROLE_COLORS } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export interface AssessmentRow {
  id: string;
  role: Role;
  name: string;
  email: string | null;
  sent: boolean;
}

type Outcome = { ok: boolean; text: string };

// Errors that will fail every email after this one too, so the batch stops.
const STOP = /limit .*used up|not authorised|isn't set up|shared_secret|can send email/i;

export function AssessmentList({ rows, source, codes, senderName, senderTitle }: {
  rows: AssessmentRow[];
  source: string;
  codes: Record<Role, string>;
  senderName: string;
  senderTitle: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(false);
  // The batch is frozen when the dialog opens, so a refresh can't change what the results are listed against.
  const [batch, setBatch] = useState<AssessmentRow[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [done, setDone] = useState(false);

  const blockedWhy = (r: AssessmentRow) => (!r.email?.trim() ? "no email address" : r.sent ? "already sent (open them to Resend)" : null);
  const picked = rows.filter((r) => selected.has(r.id));
  const blocked = picked.filter(blockedWhy);
  const ready = rows.filter((r) => !blockedWhy(r));
  const allOn = ready.length > 0 && ready.every((r) => selected.has(r.id));

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  async function sendBatch() {
    setSending(true);
    // One after another, so each result is clear and the daily limit is respected.
    for (const r of batch) {
      const input: AssessmentInput = { fullName: "", firstName: "", source, shortlistCode: codes[r.role], senderName, senderTitle };
      const res = await sendAssessment({ candidateId: r.id, input, mode: "real" }).catch(() => ({
        ok: false as const,
        error: "No answer from the dashboard. Check this candidate's log before sending again.",
      }));
      const text = res.ok ? res.message : res.error;
      setOutcomes((o) => ({ ...o, [r.id]: { ok: res.ok, text } }));
      if (!res.ok && STOP.test(res.error)) break;
    }
    setSending(false);
    setDone(true);
    setSelected(new Set());
    router.refresh();
  }

  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2 px-4">
          <Checkbox checked={allOn} disabled={!ready.length} onCheckedChange={(v) => setSelected(new Set(v === true ? ready.map((r) => r.id) : []))} />
          Select all ready ({ready.length})
        </label>
        <Button
          size="sm"
          className="ml-auto"
          disabled={!picked.length}
          onClick={() => {
            setBatch(picked.filter((r) => !blockedWhy(r)));
            setOutcomes({});
            setDone(false);
            setOpen(true);
          }}
        >
          <Send /> Send to selected ({picked.length})
        </Button>
      </div>

      <ul className="glass divide-y overflow-hidden rounded-2xl text-sm">
        {rows.map((c) => (
          <li key={c.id} className={cn("flex items-center gap-3 px-4 py-2.5 hover:bg-muted/40", selected.has(c.id) && "bg-gold-soft/80")}>
            <Checkbox checked={selected.has(c.id)} onCheckedChange={(v) => toggle(c.id, v === true)} aria-label={`Select ${c.name}`} />
            <Link href={`/mail/${c.id}/assessment`} className="font-medium hover:text-primary hover:underline">{c.name}</Link>
            <Badge color={ROLE_COLORS[c.role]}>{c.role}</Badge>
            {c.sent && <Badge color="#059669">Sent</Badge>}
            <span className="ml-auto truncate text-muted-foreground">{c.email ?? "no email"}</span>
          </li>
        ))}
        {!rows.length && <li className="px-4 py-8 text-center text-muted-foreground">Nobody matches.</li>}
      </ul>

      <Dialog open={open} onOpenChange={(o) => !sending && setOpen(o)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Send the assessment email to {batch.length} candidate{batch.length === 1 ? "" : "s"}?</DialogTitle>
            <DialogDescription>
              Sent from the HR account, one after another, signed {senderName}, each with their role&apos;s code and job description. Keep this page open until it finishes.
            </DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
            {batch.map((r) => {
              const o = outcomes[r.id];
              return (
                <li key={r.id} className="flex items-start gap-2">
                  {o ? (o.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />) : sending ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" /> : <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span>
                    <b>{r.name}</b> · {r.role} · {r.email}
                    {o && <span className={cn("block text-xs", o.ok ? "text-emerald-700" : "text-red-700")}>{o.text}</span>}
                    {!o && done && <span className="block text-xs text-amber-800">Not sent: the batch stopped.</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {!done && !sending && blocked.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-medium">Not included ({blocked.length}):</p>
              <ul className="mt-1 space-y-0.5">
                {blocked.map((r) => <li key={r.id}>{r.name}: {blockedWhy(r)}</li>)}
              </ul>
            </div>
          )}
          <DialogFooter>
            {done ? (
              <Button onClick={() => setOpen(false)}>Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setOpen(false)} disabled={sending}>Cancel</Button>
                <Button onClick={sendBatch} disabled={sending || !batch.length}>
                  {sending ? <Loader2 className="animate-spin" /> : <Send />} Send {batch.length}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
