"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, FlaskConical, Loader2, Monitor, Send, Smartphone } from "lucide-react";
import { toast } from "sonner";
import { previewAssessment, sendAssessment, type AssessmentInput } from "@/app/(app)/mail/assessment-actions";
import type { Role } from "@/lib/candidates/types";
import { ROLE_COLORS } from "@/lib/brand";
import { formatDateTime } from "@/lib/dates";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface AssessmentLogRow {
  id: string;
  mode: "test" | "real" | "resend";
  to_address: string;
  status: "sent" | "failed";
  error: string | null;
  created_at: string;
}

const FIELDS: { key: keyof AssessmentInput; label: string; hint?: string }[] = [
  { key: "fullName", label: "Full name" },
  { key: "firstName", label: "First name", hint: "Empty → first word of the full name" },
  { key: "shortlistCode", label: "Shortlisting code", hint: "Prefilled for the role; change it if needed" },
  { key: "source", label: "Applied through" },
  { key: "senderName", label: "Sender name" },
  { key: "senderTitle", label: "Sender title" },
];

export function AssessmentComposer({ candidate, initial, log, testAddresses }: {
  candidate: { id: string; name: string; role: Role; email: string | null };
  initial: AssessmentInput;
  log: AssessmentLogRow[];
  testAddresses: string[];
}) {
  const router = useRouter();
  const [input, setInput] = useState(initial);
  const [testTo, setTestTo] = useState(testAddresses[0] ?? "");
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const [preview, setPreview] = useState<{ html: string; subject: string; problems: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<null | "test" | "real">(null);
  const [confirm, setConfirm] = useState(false);
  const request = useRef(0);
  const alreadySent = log.some((l) => l.mode !== "test" && l.status === "sent");
  const blocked = !preview || preview.problems.length > 0;

  useEffect(() => {
    const id = ++request.current;
    const t = setTimeout(async () => {
      const r = await previewAssessment(candidate.id, input);
      if (id !== request.current) return;
      if (r.ok) setPreview(r);
      setError(r.ok ? null : r.error);
    }, 400);
    return () => clearTimeout(t);
  }, [input, candidate.id]);

  async function send(mode: "test" | "real") {
    setBusy(mode);
    const r = await sendAssessment({ candidateId: candidate.id, input, mode, resend: mode === "real" && alreadySent, testTo: mode === "test" ? testTo : undefined });
    setBusy(null);
    setConfirm(false);
    if (r.ok) toast.success(r.message);
    else toast.error("Email not sent", { description: r.error, duration: 10000 });
    router.refresh();
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link href="/mail" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3.5" /> Mail</Link>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">
          {candidate.name} <Badge color={ROLE_COLORS[candidate.role]}>{candidate.role}</Badge>
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Round 1 – JD &amp; Assessment email to {candidate.email ?? "— (no email on record)"}, from the HR account. {alreadySent ? <b className="text-emerald-700">Already sent.</b> : "Not sent yet."}
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-4">
          <section className="glass grid gap-3 rounded-3xl p-4 sm:grid-cols-2 sm:p-5">
            {FIELDS.map((f) => (
              <div key={f.key} className="flex flex-col gap-1.5">
                <Label htmlFor={`a-${f.key}`} className="text-xs">{f.label}</Label>
                <Input id={`a-${f.key}`} value={input[f.key]} onChange={(e) => setInput((v) => ({ ...v, [f.key]: e.target.value }))} />
                {f.hint && <span className="text-[11px] text-muted-foreground">{f.hint}</span>}
              </div>
            ))}
          </section>

          {preview?.problems.map((p) => <p key={p} className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{p}</p>)}
          {error && <p className="text-sm text-red-700">{error}</p>}

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => send("test")} disabled={!!busy || blocked}>
              {busy === "test" ? <Loader2 className="animate-spin" /> : <FlaskConical />} Send test to
            </Button>
            <select className="h-8 max-w-56 rounded-lg border border-black/10 bg-white/80 px-2 text-xs" value={testTo} onChange={(e) => setTestTo(e.target.value)} aria-label="Test email goes to">
              {testAddresses.map((a) => <option key={a}>{a}</option>)}
            </select>
            <Button size="sm" className="ml-auto" onClick={() => setConfirm(true)} disabled={!!busy || blocked}>
              <Send /> {alreadySent ? "Resend to candidate" : "Send to candidate"}
            </Button>
          </div>

          <section className="glass rounded-3xl p-4 sm:p-5">
            <h2 className="mb-2 text-base font-semibold">Assessment emails sent</h2>
            {!log.length && <p className="text-sm text-muted-foreground">None yet.</p>}
            <ul className="flex flex-col gap-1.5 text-sm">
              {log.map((l) => (
                <li key={l.id}>
                  {formatDateTime(l.created_at)} · {l.mode === "test" ? "Test" : l.mode === "resend" ? "Resend" : "Real"} to {l.to_address} ·{" "}
                  {l.status === "sent" ? <span className="text-emerald-700">Sent</span> : <span className="text-red-700">{l.error ?? "Failed"}</span>}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="glass flex flex-col gap-3 rounded-3xl p-3 sm:p-4 lg:sticky lg:top-20 lg:self-start">
          <div className="flex items-center gap-2 text-xs">
            <span className="min-w-0 flex-1 truncate"><span className="text-muted-foreground">Subject:</span> <b>{preview?.subject}</b></span>
            <Button size="sm" variant={view === "desktop" ? "secondary" : "ghost"} onClick={() => setView("desktop")} aria-label="Desktop width"><Monitor /></Button>
            <Button size="sm" variant={view === "mobile" ? "secondary" : "ghost"} onClick={() => setView("mobile")} aria-label="Phone width"><Smartphone /></Button>
          </div>
          {preview ? (
            <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="keep-light mx-auto block h-[70vh] min-h-[480px] rounded-lg bg-white shadow-sm" style={{ width: view === "desktop" ? "100%" : 390, maxWidth: view === "desktop" ? 640 : 390 }} />
          ) : (
            <div className="flex h-[60vh] items-center justify-center">{!error && <Loader2 className="size-5 animate-spin text-muted-foreground" />}</div>
          )}
        </div>
      </div>

      <Dialog open={confirm} onOpenChange={(o) => !busy && setConfirm(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{alreadySent ? "Send the assessment email again?" : "Send the assessment email?"}</DialogTitle>
            <DialogDescription>
              To <b>{candidate.email}</b>, shortlisting code <b>{input.shortlistCode}</b>.{alreadySent ? " They already received it once." : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={!!busy}>Cancel</Button>
            <Button onClick={() => send("real")} disabled={!!busy}>{busy === "real" ? <Loader2 className="animate-spin" /> : <Send />} {alreadySent ? "Resend" : "Send"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
