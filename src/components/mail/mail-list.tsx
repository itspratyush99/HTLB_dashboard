"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CheckCircle2, ChevronRight, Loader2, Mail, Send, XCircle } from "lucide-react";
import { toast } from "sonner";
import { sendWelcomeEmail } from "@/app/(app)/mail/actions";
import type { Role } from "@/lib/candidates/types";
import { ROLE_COLORS } from "@/lib/brand";
import { formatDate, formatDateTime } from "@/lib/dates";
import { MAX_SELECTED_SEND } from "@/lib/mail/config";
import { coerceDraft, defaultDraft, draftProblems } from "@/lib/mail/draft";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";

export interface MailRow {
  id: string;
  role: Role;
  name: string;
  email: string | null;
  primary_phone: string | null;
  current_location: string | null;
  stage_changed_at: string;
  draft: unknown | null;
  draft_updated_at: string | null;
  last_email: { status: "sent" | "failed"; mode: "real" | "resend"; at: string; error: string | null; to: string; by: string | null; loi_attached: boolean } | null;
  last_test_at: string | null;
}

type StatusFilter = "all" | "not_sent" | "sent" | "failed";
type SendOutcome = { id: string; ok: boolean; text: string };

/** The Mail page list: who is waiting, whose details are ready, who was emailed, and "Send to selected". */
export function MailList({ rows, stage, senderName }: { rows: MailRow[]; stage: { name: string; color: string } | null; senderName: string }) {
  const router = useRouter();
  const [role, setRole] = useState<"all" | Role>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcomes, setOutcomes] = useState<SendOutcome[] | null>(null);

  // What's still missing for each candidate (empty = ready to send).
  const problems = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const r of rows) {
      if (!r.draft) map.set(r.id, ["No details filled in yet"]);
      else map.set(r.id, draftProblems(coerceDraft(r.draft, defaultDraft(r, senderName), r.role)));
    }
    return map;
  }, [rows, senderName]);

  const statusOf = (r: MailRow): Exclude<StatusFilter, "all"> => (!r.last_email ? "not_sent" : r.last_email.status === "sent" ? "sent" : "failed");
  const shown = rows.filter((r) => (role === "all" || r.role === role) && (status === "all" || statusOf(r) === status));
  const counts = { all: rows.length, not_sent: rows.filter((r) => statusOf(r) === "not_sent").length, sent: rows.filter((r) => statusOf(r) === "sent").length, failed: rows.filter((r) => statusOf(r) === "failed").length };

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const picked = rows.filter((r) => selected.has(r.id));
  const sendable = picked.filter((r) => statusOf(r) !== "sent" && !problems.get(r.id)?.length);
  const skipped = picked.filter((r) => !sendable.includes(r));

  async function sendSelected() {
    setSending(true);
    const results: SendOutcome[] = [];
    // One after another, so each result is clear and the daily limit is respected.
    for (const r of sendable) {
      const res = await sendWelcomeEmail({ candidateId: r.id, mode: "real" });
      results.push({ id: r.id, ok: res.ok, text: res.ok ? res.message : res.error });
      setOutcomes([...results]);
    }
    setSending(false);
    const okCount = results.filter((x) => x.ok).length;
    if (okCount === results.length) toast.success(`Sent ${okCount} email${okCount === 1 ? "" : "s"}`);
    else toast.error(`${results.length - okCount} of ${results.length} failed`, { description: "See the list for the reasons." });
    setSelected(new Set());
    router.refresh();
  }

  if (!rows.length) {
    return (
      <div className="glass rounded-2xl border-dashed p-12 text-center">
        <Mail className="mx-auto mb-3 size-8 text-muted-foreground" />
        <p className="font-medium">Nobody in {stage?.name ?? "the Mail stage"} yet</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
          In the All, ZBM or HOS tab, tick the candidates you&apos;ve selected and use <b>Move to stage… → {stage?.name ?? "Selected"}</b>. They appear here, ready for their welcome email.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<"all" | Role>
          value={role}
          onChange={setRole}
          options={[{ value: "all", label: "All" }, { value: "ZBM", label: "ZBM" }, { value: "HOS", label: "HOS" }]}
        />
        <Segmented<StatusFilter>
          value={status}
          onChange={setStatus}
          options={[
            { value: "all", label: `Everyone ${counts.all}` },
            { value: "not_sent", label: `Not sent ${counts.not_sent}` },
            { value: "sent", label: `Sent ${counts.sent}`, tone: "positive" },
            { value: "failed", label: `Failed ${counts.failed}`, tone: "warning" },
          ]}
        />
        {stage && <span className="ml-auto text-xs text-muted-foreground">Stage: <Badge color={stage.color}>{stage.name}</Badge></span>}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top)+0.5rem)] lg:top-[calc(env(safe-area-inset-top)+0.875rem)] z-30 flex flex-wrap items-center gap-3 rounded-2xl border border-gold/40 bg-gold-soft/90 px-4 py-2.5 text-sm shadow-sm backdrop-blur-xl">
          <span><b>{selected.size}</b> selected</span>
          <button className="text-muted-foreground hover:text-foreground hover:underline" onClick={() => setSelected(new Set())}>Clear selection</button>
          <Button
            size="sm"
            className="ml-auto"
            disabled={selected.size > MAX_SELECTED_SEND}
            title={selected.size > MAX_SELECTED_SEND ? `At most ${MAX_SELECTED_SEND} at a time` : undefined}
            onClick={() => {
              setOutcomes(null);
              setConfirmOpen(true);
            }}
          >
            <Send /> Send to selected
          </Button>
          {selected.size > MAX_SELECTED_SEND && <span className="w-full text-xs text-amber-800">Select at most {MAX_SELECTED_SEND} at a time.</span>}
        </div>
      )}

      <div className="glass overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-black/[0.025] text-left text-xs text-muted-foreground">
              <tr className="border-b">
                <th className="w-10 px-3 py-2.5" />
                <th className="px-3 font-medium">Name</th>
                <th className="px-3 font-medium">Role</th>
                <th className="px-3 font-medium">Email</th>
                <th className="px-3 font-medium">Details</th>
                <th className="px-3 font-medium">Email status</th>
                <th className="px-3 font-medium">In stage since</th>
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const p = problems.get(r.id) ?? [];
                const s = statusOf(r);
                return (
                  <tr key={r.id} className={cn("border-b last:border-0 hover:bg-muted/40", selected.has(r.id) && "bg-gold-soft/80")}>
                    <td className="px-3 py-2.5">
                      <Checkbox checked={selected.has(r.id)} onCheckedChange={(v) => toggle(r.id, v === true)} aria-label={`Select ${r.name}`} />
                    </td>
                    <td className="px-3 font-medium">
                      <Link href={`/mail/${r.id}`} className="hover:text-primary hover:underline">{r.name}</Link>
                    </td>
                    <td className="px-3"><Badge color={ROLE_COLORS[r.role]}>{r.role}</Badge></td>
                    <td className="max-w-56 truncate px-3">{r.email ?? <span className="text-red-600">no email</span>}</td>
                    <td className="px-3">
                      {p.length === 0 ? (
                        <Badge color="#059669">Ready</Badge>
                      ) : (
                        <span className="text-xs text-amber-800" title={p.join("\n")}>
                          {r.draft ? `${p.length} missing` : "Not filled in"}
                        </span>
                      )}
                    </td>
                    <td className="px-3">
                      {s === "not_sent" ? (
                        <span className="text-xs text-muted-foreground">
                          Not sent{r.last_test_at ? ` · test ${formatDate(r.last_test_at)}` : ""}
                        </span>
                      ) : s === "sent" ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-700" title={`To ${r.last_email!.to}`}>
                          <CheckCircle2 className="size-3.5" /> {r.last_email!.mode === "resend" ? "Re-sent" : "Sent"} {formatDateTime(r.last_email!.at)}
                          {r.last_email!.by ? ` · ${r.last_email!.by}` : ""}
                        </span>
                      ) : (
                        <span className="inline-flex max-w-72 items-center gap-1 truncate text-xs text-red-700" title={r.last_email!.error ?? ""}>
                          <XCircle className="size-3.5 shrink-0" /> Failed: {r.last_email!.error}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 text-xs text-muted-foreground">{formatDate(r.stage_changed_at)}</td>
                    <td className="pr-3">
                      <Link href={`/mail/${r.id}`} aria-label={`Open ${r.name}`} className="text-muted-foreground hover:text-primary">
                        <ChevronRight className="size-4" />
                      </Link>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && (
                <tr><td colSpan={8} className="px-3 py-10 text-center text-muted-foreground">Nobody matches these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Dialog open={confirmOpen} onOpenChange={(o) => !sending && setConfirmOpen(o)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Send the welcome email to {sendable.length} candidate{sendable.length === 1 ? "" : "s"}?</DialogTitle>
            <DialogDescription>Each gets their own email with their saved details{sendable.some((r) => r.draft) ? " (and their LOI where ticked)" : ""}. They are sent one after another.</DialogDescription>
          </DialogHeader>
          <ul className="max-h-72 space-y-1.5 overflow-y-auto text-sm">
            {sendable.map((r) => {
              const o = outcomes?.find((x) => x.id === r.id);
              return (
                <li key={r.id} className="flex items-start gap-2">
                  {o ? (o.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-red-600" />) : sending ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" /> : <Mail className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  <span>
                    <b>{r.name}</b> · {r.email}
                    {o && <span className={cn("block text-xs", o.ok ? "text-emerald-700" : "text-red-700")}>{o.text}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {skipped.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p className="font-medium">Not included ({skipped.length}):</p>
              <ul className="mt-1 space-y-0.5">
                {skipped.map((r) => (
                  <li key={r.id}>
                    {r.name}: {statusOf(r) === "sent" ? "already sent (open them to Resend)" : (problems.get(r.id) ?? []).join(", ")}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <DialogFooter>
            {outcomes && !sending ? (
              <Button onClick={() => setConfirmOpen(false)}>Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setConfirmOpen(false)} disabled={sending}>Cancel</Button>
                <Button onClick={sendSelected} disabled={sending || sendable.length === 0}>
                  {sending ? <Loader2 className="animate-spin" /> : <Send />} Send {sendable.length}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
