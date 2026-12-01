"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRightLeft, CheckCircle2, FileText, FlaskConical, Loader2, Monitor, RotateCcw, Save, Send, Smartphone, XCircle } from "lucide-react";
import { toast } from "sonner";
import { previewLoi, previewWelcomeEmail, saveMailDraft, sendWelcomeEmail } from "@/app/(app)/mail/actions";
import type { Interviewer, Role, Stage } from "@/lib/candidates/types";
import { ROLE_COLORS } from "@/lib/brand";
import { formatDateTime } from "@/lib/dates";
import { ROLE_TITLES } from "@/lib/mail/config";
import { draftProblems, type MailDraft } from "@/lib/mail/draft";
import { defaultLoi, inr, lpa, monthly, type LoiDetails } from "@/lib/mail/loi";
import { firstNameOf, welcomeSubject, type WelcomeDetails } from "@/lib/mail/welcome";
import type { Viewer } from "@/lib/viewer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Segmented } from "@/components/ui/segmented";
import { MoveDialog } from "@/components/candidates/move-dialog";

export interface EmailLogRow {
  id: string;
  mode: "test" | "real" | "resend";
  to_address: string;
  cc: string | null;
  subject: string;
  status: "sent" | "failed";
  error: string | null;
  loi_attached: boolean;
  created_at: string;
  sender: { full_name: string } | null;
}

interface Props {
  candidate: { id: string; name: string; role: Role; email: string | null; stage: { id: number; name: string; color: string } | null };
  initialDraft: MailDraft;
  hasSavedDraft: boolean;
  log: EmailLogRow[];
  me: { email: string; name: string };
  testAddresses: string[]; // where "Send test" may go (own email first)
  stages: Stage[];
  interviewers: Interviewer[];
  viewer: Viewer;
}

type Busy = null | "save" | "test" | "real";

/** One candidate's welcome email + LOI: details form, live preview, test / real send, and the email log. */
export function MailComposer({ candidate, initialDraft, hasSavedDraft, log, me, testAddresses, stages, interviewers, viewer }: Props) {
  const router = useRouter();
  const [testTo, setTestTo] = useState(testAddresses[0] ?? me.email);
  const [draft, setDraft] = useState<MailDraft>(initialDraft);
  const [savedJson, setSavedJson] = useState(hasSavedDraft ? JSON.stringify(initialDraft) : "");
  const [busy, setBusy] = useState<Busy>(null);
  const [confirm, setConfirm] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [justSent, setJustSent] = useState(false);

  const alreadySent = log.some((l) => l.mode !== "test" && l.status === "sent");
  const problems = useMemo(() => draftProblems(draft), [draft]);
  const dirty = JSON.stringify(draft) !== savedJson;

  // ---- draft editing
  const setEmail = <K extends keyof WelcomeDetails>(k: K, v: WelcomeDetails[K]) =>
    setDraft((d) => {
      const email = { ...d.email, [k]: v };
      // The LOI name follows the full name until someone changes it on its own.
      const loi = k === "fullName" && d.loi.candidateName === d.email.fullName ? { ...d.loi, candidateName: String(v) } : d.loi;
      return { ...d, email, loi };
    });
  const setLoi = <K extends keyof LoiDetails>(k: K, v: LoiDetails[K]) => setDraft((d) => ({ ...d, loi: { ...d.loi, [k]: v } }));

  // ---- live email preview (rendered on the server from the real template)
  const [preview, setPreview] = useState<{ html: string; subject: string } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [view, setView] = useState<"desktop" | "mobile">("desktop");
  const [tab, setTab] = useState<"email" | "loi">("email");
  const previewReq = useRef(0);
  const emailJson = JSON.stringify(draft.email);
  useEffect(() => {
    const id = ++previewReq.current;
    const t = setTimeout(async () => {
      const r = await previewWelcomeEmail(candidate.id, draft);
      if (id !== previewReq.current) return;
      if (r.ok) {
        setPreview({ html: r.html, subject: r.subject });
        setPreviewError(null);
      } else setPreviewError(r.error);
    }, 400);
    return () => clearTimeout(t);
    // Only the email part changes the email preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emailJson, candidate.id]);

  // ---- LOI preview: rebuilt automatically a moment after the letter's details change (while its tab is open)
  const [loiUrl, setLoiUrl] = useState<string | null>(null);
  const [loiFor, setLoiFor] = useState<string>("");
  const [loiBusy, setLoiBusy] = useState(false);
  const [loiError, setLoiError] = useState<string | null>(null);
  const loiReq = useRef(0);
  const loiJson = JSON.stringify(draft.loi);
  const loiStale = loiFor !== loiJson;
  useEffect(() => () => {
    if (loiUrl) URL.revokeObjectURL(loiUrl);
  }, [loiUrl]);
  useEffect(() => {
    if (tab !== "loi" || !draft.attachLoi || !loiStale) return;
    const id = ++loiReq.current;
    const t = setTimeout(async () => {
      setLoiBusy(true);
      const r = await previewLoi(candidate.id, { ...draft, loi: JSON.parse(loiJson) });
      if (id !== loiReq.current) return; // a newer change is already on its way
      setLoiBusy(false);
      setLoiFor(loiJson);
      if (!r.ok) return setLoiError(r.error);
      setLoiError(null);
      const bytes = Uint8Array.from(atob(r.base64), (ch) => ch.charCodeAt(0));
      setLoiUrl(URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })));
    }, loiUrl ? 700 : 0);
    return () => clearTimeout(t);
    // Only the letter's details (and opening its tab) rebuild the PDF.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, draft.attachLoi, loiJson, candidate.id]);

  // ---- actions
  async function save() {
    setBusy("save");
    const r = await saveMailDraft(candidate.id, draft);
    setBusy(null);
    if (!r.ok) return toast.error("Couldn't save", { description: r.error });
    setSavedJson(JSON.stringify(draft));
    toast.success("Details saved");
  }

  async function send(mode: "test" | "real") {
    setBusy(mode);
    const r = await sendWelcomeEmail({ candidateId: candidate.id, mode, resend: mode === "real" && alreadySent, draft, testTo: mode === "test" ? testTo : undefined });
    setBusy(null);
    setConfirm(false);
    if (!r.ok) {
      toast.error(mode === "test" ? "Test not sent" : "Email not sent", { description: r.error, duration: 10000 });
    } else {
      setSavedJson(JSON.stringify(draft));
      toast.success(r.message);
      if (mode === "real") setJustSent(true);
    }
    router.refresh();
  }

  const fullTitle = ROLE_TITLES[candidate.role];

  return (
    <div className="flex flex-col gap-4 pb-24">
      {/* Title */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/mail" className="mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> Mail
          </Link>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight sm:text-[28px]">
            {candidate.name}
            <Badge color={ROLE_COLORS[candidate.role]}>{candidate.role}</Badge>
            {candidate.stage && <Badge color={candidate.stage.color}>{candidate.stage.name}</Badge>}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Welcome email as {fullTitle}
            {draft.attachLoi ? " with the Letter of Intent attached" : ""}.{" "}
            {alreadySent ? <b className="text-emerald-700">Already sent.</b> : "Not sent yet."}
          </p>
        </div>
      </div>

      {justSent && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="size-4" /> Email sent to {candidate.name}. Move them to the next stage (e.g. LOI Sent)?
          <Button size="sm" variant="outline" className="ml-auto" onClick={() => setMoveOpen(true)}>
            <ArrowRightLeft /> Move stage…
          </Button>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        {/* ------------------------------------------------ form */}
        <div className="flex flex-col gap-4">
          <Card title="Email to the candidate">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="To *" hint="Saved as the candidate's email when sent" value={draft.email.to} onChange={(v) => setEmail("to", v)} type="email" />
              <Field label="CC" hint="Several? Separate with commas" value={draft.email.cc} onChange={(v) => setEmail("cc", v)} />
              <Field label="Full name *" value={draft.email.fullName} onChange={(v) => setEmail("fullName", v)} />
              <Field label="First name" hint={`Empty → "${firstNameOf({ ...draft.email, firstName: "" })}"`} value={draft.email.firstName} onChange={(v) => setEmail("firstName", v)} />
              <Field label="Department *" placeholder="e.g. Sales & Business Development" value={draft.email.department} onChange={(v) => setEmail("department", v)} />
              <Field label="Reporting to (manager) *" value={draft.email.manager} onChange={(v) => setEmail("manager", v)} />
              <Field label="Joining date *" type="date" value={draft.email.joiningDate} onChange={(v) => setEmail("joiningDate", v)} />
              <Field label="Reporting time *" type="time" value={draft.email.reportingTime} onChange={(v) => setEmail("reportingTime", v)} />
              <Field label="Employee ID *" placeholder="e.g. HTLB-0616" value={draft.email.employeeId} onChange={(v) => setEmail("employeeId", v)} />
              <Field label="Location *" value={draft.email.location} onChange={(v) => setEmail("location", v)} />
            </div>
          </Card>

          <Card title="Signed by">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Sender name *" value={draft.email.senderName} onChange={(v) => setEmail("senderName", v)} />
              <Field label="Sender title *" value={draft.email.senderTitle} onChange={(v) => setEmail("senderTitle", v)} />
            </div>
          </Card>

          <Card
            title="Letter of Intent (PDF)"
            action={
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={draft.attachLoi} onCheckedChange={(v) => setDraft((d) => ({ ...d, attachLoi: v === true }))} /> Attach to the email
              </label>
            }
          >
            {!draft.attachLoi ? (
              <p className="text-sm text-muted-foreground">The email goes without the LOI.</p>
            ) : (
              <div className="flex flex-col gap-4">
                {candidate.role === "HOS" && (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    The HOS letter&apos;s figures and wording are a first draft based on the ZBM sample. Check them before sending real HOS letters.
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field label="Name on the letter *" value={draft.loi.candidateName} onChange={(v) => setLoi("candidateName", v)} />
                  <Field label="Designation *" value={draft.loi.designation} onChange={(v) => setLoi("designation", v)} />
                  <Field label="Short code *" value={draft.loi.designationCode} onChange={(v) => setLoi("designationCode", v)} />
                  <Field label="Subtitle" value={draft.loi.roleTagline} onChange={(v) => setLoi("roleTagline", v)} />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Money label="Annual fixed CTC (₹) *" value={draft.loi.annualCtc} onChange={(v) => setLoi("annualCtc", v)} hint={`${lpa(draft.loi.annualCtc)} · ₹${inr(monthly(draft.loi.annualCtc))} a month`} />
                  <Money label="Joining bonus (₹)" value={draft.loi.joiningBonus} onChange={(v) => setLoi("joiningBonus", v)} />
                  <Field label="Monthly lead allocation *" value={draft.loi.monthlyLeads} onChange={(v) => setLoi("monthlyLeads", v)} />
                  <Money label="Closures per month (benchmark)" value={draft.loi.closureBenchmark} onChange={(v) => setLoi("closureBenchmark", Math.round(v))} hint={`${draft.loi.closureBenchmark} qualifying closures per month`} />
                  <Money label="Incentive per closure above benchmark (₹)" value={draft.loi.additionalIncentive} onChange={(v) => setLoi("additionalIncentive", v)} />
                  <Money label="Annual LTC, up to (₹)" value={draft.loi.annualLtc} onChange={(v) => setLoi("annualLtc", v)} />
                  <div className="sm:col-span-2">
                    <Field label="Confirmation to permanent contract *" value={draft.loi.confirmationCondition} onChange={(v) => setLoi("confirmationCondition", v)} />
                  </div>
                </div>

                <details className="rounded-xl border border-black/[0.06] bg-white/50 p-3">
                  <summary className="cursor-pointer text-sm font-medium">Work structure</summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <Field label="Work structure" value={draft.loi.workStructure} onChange={(v) => setLoi("workStructure", v)} />
                    <Field label="Working days" value={draft.loi.workingDays} onChange={(v) => setLoi("workingDays", v)} />
                    <Field label="Reporting structure" value={draft.loi.reportingTo} onChange={(v) => setLoi("reportingTo", v)} />
                    <Field label="Performance review" value={draft.loi.performanceReview} onChange={(v) => setLoi("performanceReview", v)} />
                    <div className="sm:col-span-2">
                      <Field label="Business model" value={draft.loi.businessModel} onChange={(v) => setLoi("businessModel", v)} />
                    </div>
                  </div>
                </details>

                <details className="rounded-xl border border-black/[0.06] bg-white/50 p-3">
                  <summary className="cursor-pointer text-sm font-medium">Career path ({draft.loi.careerPath.length} steps)</summary>
                  <div className="mt-3 flex flex-col gap-3">
                    {draft.loi.careerPath.map((step, i) => (
                      <div key={i} className="grid gap-2 sm:grid-cols-3">
                        {(["title", "note", "pay"] as const).map((k) => (
                          <Input
                            key={k}
                            value={step[k]}
                            aria-label={`Step ${i + 1} ${k}`}
                            placeholder={k === "title" ? "Title" : k === "note" ? "Requirement" : "Pay"}
                            onChange={(e) => setLoi("careerPath", draft.loi.careerPath.map((s, j) => (j === i ? { ...s, [k]: e.target.value } : s)))}
                          />
                        ))}
                      </div>
                    ))}
                  </div>
                </details>

                <Button
                  variant="ghost"
                  size="sm"
                  className="self-start"
                  onClick={() => setDraft((d) => ({ ...d, loi: defaultLoi(candidate.role, d.loi.candidateName || d.email.fullName) }))}
                >
                  <RotateCcw /> Reset the letter to the {candidate.role} defaults
                </Button>
              </div>
            )}
          </Card>
        </div>

        {/* ------------------------------------------------ preview */}
        <div className="lg:sticky lg:top-20 lg:self-start">
          <div className="glass flex flex-col gap-3 rounded-3xl p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Segmented<"email" | "loi">
                value={tab}
                onChange={setTab}
                options={[{ value: "email", label: "Email" }, { value: "loi", label: "Letter of Intent" }]}
              />
              {tab === "email" && (
                <div className="ml-auto flex gap-1">
                  <Button size="sm" variant={view === "desktop" ? "secondary" : "ghost"} onClick={() => setView("desktop")} aria-label="Desktop width"><Monitor /></Button>
                  <Button size="sm" variant={view === "mobile" ? "secondary" : "ghost"} onClick={() => setView("mobile")} aria-label="Phone width"><Smartphone /></Button>
                </div>
              )}
            </div>

            {tab === "email" ? (
              <>
                <div className="rounded-xl bg-white/70 px-3 py-2 text-xs">
                  <div><span className="text-muted-foreground">Subject:</span> <b>{preview?.subject ?? welcomeSubject(draft.email)}</b></div>
                  <div className="truncate"><span className="text-muted-foreground">To:</span> {draft.email.to || "—"}{draft.email.cc ? ` · CC ${draft.email.cc}` : ""}</div>
                  {draft.attachLoi && <div className="text-muted-foreground">Attachment: Letter of Intent (PDF)</div>}
                </div>
                {previewError && <p className="text-xs text-red-700">{previewError}</p>}
                <div className="overflow-hidden rounded-xl border border-black/[0.06] bg-[#e9e9e4] p-2">
                  {preview ? (
                    <iframe
                      title="Email preview"
                      sandbox=""
                      srcDoc={preview.html}
                      className="keep-light mx-auto block h-[70vh] min-h-[480px] rounded-lg shadow-sm transition-[width]"
                      style={{ width: view === "desktop" ? "100%" : 390, maxWidth: view === "desktop" ? 640 : 390, background: "#fff" }}
                    />
                  ) : (
                    <div className="flex h-[60vh] items-center justify-center"><Loader2 className="size-5 animate-spin text-muted-foreground" /></div>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Missing details show as [labels]. The real email loads its pictures from the live site.</p>
              </>
            ) : !draft.attachLoi ? (
              <p className="p-6 text-center text-sm text-muted-foreground">The LOI isn&apos;t attached. Tick &quot;Attach to the email&quot; to include it.</p>
            ) : (
              <>
                <div className="flex min-h-5 flex-wrap items-center gap-2 text-xs">
                  {loiBusy ? (
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground"><Loader2 className="size-3.5 animate-spin" /> Updating the letter…</span>
                  ) : loiError ? (
                    <span className="inline-flex items-start gap-1.5 text-amber-800"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> Can&apos;t show the letter yet: {loiError}</span>
                  ) : loiUrl ? (
                    <span className="inline-flex items-center gap-1.5 text-emerald-700"><CheckCircle2 className="size-3.5" /> Up to date: this is exactly the PDF that will be attached.</span>
                  ) : null}
                </div>
                {loiUrl ? (
                  <iframe title="LOI preview" src={loiUrl} className={`keep-light h-[75vh] min-h-[520px] w-full rounded-xl border border-black/[0.06] bg-white transition-opacity ${loiBusy ? "opacity-60" : ""}`} />
                ) : (
                  <div className="flex h-[60vh] items-center justify-center rounded-xl border border-dashed border-black/15">
                    {loiBusy ? <Loader2 className="size-5 animate-spin text-muted-foreground" /> : <FileText className="size-6 text-muted-foreground" />}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Email log */}
      <Card title="Emails sent to this candidate">
        {!log.length ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <div className="-mx-1 overflow-x-auto px-1">
            <table className="w-full min-w-[40rem] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr>
                  <th className="pb-2 font-medium">When (IST)</th>
                  <th className="pb-2 font-medium">Type</th>
                  <th className="pb-2 font-medium">To</th>
                  <th className="pb-2 font-medium">Result</th>
                  <th className="pb-2 font-medium">By</th>
                </tr>
              </thead>
              <tbody>
                {log.map((l) => (
                  <tr key={l.id} className="border-t border-black/[0.06] align-top">
                    <td className="whitespace-nowrap py-2 pr-3">{formatDateTime(l.created_at)}</td>
                    <td className="py-2 pr-3">
                      <Badge color={l.mode === "test" ? "#64748b" : l.mode === "resend" ? "#7c3aed" : "#1f4d36"}>{l.mode === "test" ? "Test" : l.mode === "resend" ? "Resend" : "Sent"}</Badge>
                      {l.loi_attached && <span className="ml-1 text-xs text-muted-foreground">+ LOI</span>}
                    </td>
                    <td className="max-w-56 truncate py-2 pr-3">{l.to_address}{l.cc ? <span className="text-xs text-muted-foreground"> · CC {l.cc}</span> : null}</td>
                    <td className="py-2 pr-3">
                      {l.status === "sent" ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="size-3.5" /> Sent</span>
                      ) : (
                        <span className="inline-flex items-start gap-1 text-red-700"><XCircle className="mt-0.5 size-3.5 shrink-0" /> {l.error ?? "Failed"}</span>
                      )}
                    </td>
                    <td className="py-2">{l.sender?.full_name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Action bar */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-black/[0.06] bg-white/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-2 px-3 py-2.5 sm:px-6">
          {problems.length > 0 ? (
            <span className="mr-auto inline-flex min-w-0 items-center gap-1.5 text-xs text-amber-800" title={problems.join("\n")}>
              <AlertTriangle className="size-3.5 shrink-0" />
              <span className="truncate">{problems.length} to fix: {problems[0]}{problems.length > 1 ? ` (+${problems.length - 1} more)` : ""}</span>
            </span>
          ) : (
            <span className="mr-auto inline-flex items-center gap-1.5 text-xs text-emerald-700"><CheckCircle2 className="size-3.5" /> Ready to send{dirty ? " · unsaved changes" : ""}</span>
          )}
          <Button variant="outline" size="sm" onClick={save} disabled={!!busy || !dirty}>
            {busy === "save" ? <Loader2 className="animate-spin" /> : <Save />} Save details
          </Button>
          <div className="flex items-center rounded-full border border-black/10 bg-white/70">
            <Button variant="ghost" size="sm" onClick={() => send("test")} disabled={!!busy || problems.length > 0} title={`Sends to ${testTo} with [TEST] in the subject. The candidate is not marked as sent.`}>
              {busy === "test" ? <Loader2 className="animate-spin" /> : <FlaskConical />} Send test to
            </Button>
            <select
              className="h-8 max-w-48 truncate rounded-r-full border-l border-black/10 bg-transparent pl-2 pr-1 text-xs"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
              disabled={!!busy}
              aria-label="Test email goes to"
            >
              {testAddresses.map((a) => (
                <option key={a} value={a}>{a === me.email ? `me (${a})` : a}</option>
              ))}
            </select>
          </div>
          <Button size="sm" onClick={() => setConfirm(true)} disabled={!!busy || problems.length > 0}>
            {busy === "real" ? <Loader2 className="animate-spin" /> : <Send />} {alreadySent ? "Resend to candidate" : "Send to candidate"}
          </Button>
        </div>
      </div>

      <Dialog open={confirm} onOpenChange={(o) => busy !== "real" && setConfirm(o)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{alreadySent ? "Send the welcome email again?" : "Send the welcome email?"}</DialogTitle>
            <DialogDescription>
              To <b>{draft.email.to}</b>{draft.email.cc ? <> (CC {draft.email.cc})</> : null}
              {draft.attachLoi ? " with the Letter of Intent attached" : ""}.
              {alreadySent ? " They already received it once." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-xl bg-white/70 px-3 py-2 text-xs">
            <div><span className="text-muted-foreground">Subject:</span> <b>{welcomeSubject(draft.email)}</b></div>
            {draft.attachLoi && (
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Attachment:</span> Letter of Intent ({draft.loi.designationCode} · {lpa(draft.loi.annualCtc)})
                <button
                  type="button"
                  className="font-medium text-primary hover:underline"
                  onClick={() => {
                    setConfirm(false);
                    setTab("loi");
                  }}
                >
                  Review the letter first
                </button>
              </div>
            )}
          </div>
          {!log.some((l) => l.mode === "test" && l.status === "sent") && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              No test has been sent for this candidate yet. Consider <b>Send test</b> first.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(false)} disabled={busy === "real"}>Cancel</Button>
            <Button onClick={() => send("real")} disabled={busy === "real"}>
              {busy === "real" ? <Loader2 className="animate-spin" /> : <Send />} {alreadySent ? "Resend" : "Send"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <MoveDialog
        open={moveOpen}
        onOpenChange={setMoveOpen}
        ids={[candidate.id]}
        stages={stages}
        interviewers={interviewers}
        heading={`Move ${candidate.name}`}
        viewer={viewer}
        onMoved={() => {
          setJustSent(false);
          router.refresh();
        }}
      />
    </div>
  );
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="glass rounded-3xl p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Field({ label, value, onChange, type = "text", placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; type?: string; placeholder?: string; hint?: string }) {
  const id = `f-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input id={id} type={type} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {hint && <span className="text-[11px] text-muted-foreground">{hint}</span>}
    </div>
  );
}

function Money({ label, value, onChange, hint }: { label: string; value: number; onChange: (v: number) => void; hint?: string }) {
  const id = `m-${label.replace(/\W+/g, "-").toLowerCase()}`;
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="text-xs">{label}</Label>
      <Input id={id} type="number" min={0} inputMode="numeric" value={Number.isFinite(value) ? String(value) : ""} onChange={(e) => onChange(e.target.value === "" ? 0 : Number(e.target.value))} />
      <span className="text-[11px] text-muted-foreground">{hint ?? `₹${inr(value || 0)}`}</span>
    </div>
  );
}
