"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRightLeft, CalendarClock, CalendarPlus, Download, ExternalLink, Loader2, Mail, MessageCircle, MessageSquareReply, Tag as TagIcon, Trash2, Upload, UserRound, Users } from "lucide-react";
import { ScheduleDialog } from "@/components/oneone/schedule-dialog";
import { toast } from "sonner";
import { RESCHEDULED_COLOR, sourceLabel } from "@/lib/candidates/rescheduled";
import { StarButton } from "./columns";
import { formatInterviewTime } from "@/lib/interview-list/parse";
import { createClient } from "@/lib/supabase/client";
import { formatDate, formatDateTime } from "@/lib/dates";
import { describeEvent, type HistoryEvent } from "@/lib/candidates/history";
import type { CandidateRow, Interviewer, Stage } from "@/lib/candidates/types";
import { ROLE_COLORS } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogDescription, DialogTitle, SheetContent } from "@/components/ui/dialog";
import { DeleteDialog } from "./delete-dialog";
import { InterviewerDialog, MoveDialog } from "./move-dialog";
import type { Viewer } from "@/lib/viewer";
import Link from "next/link";
import type { WhatsAppStatus } from "@/lib/whatsapp/webhook";
import { WhatsAppStatusBadge } from "@/components/whatsapp/status";

type Detail = CandidateRow & {
  raw: Record<string, string | null>;
  doctorate: { degree: string | null; specialization: string | null; institute: string | null } | null;
  naukri_pipeline_stage: string | null;
  upload_file_name: string | null;
  created_by_name: string | null;
};

type WaMessage = {
  id: string;
  campaign: string;
  campaign_label: string | null;
  status: WhatsAppStatus;
  error: string | null;
  reply_text: string | null;
  replies: number;
  created_at: string;
  delivered_at: string | null;
  read_at: string | null;
  last_reply_at: string | null;
};

/** Side panel for one candidate: every detail, quick actions, and the full history timeline. */
export function CandidateDrawer({
  candidateId,
  onClose,
  stages,
  interviewers,
  viewer,
  onChanged,
}: {
  candidateId: string | null;
  onClose: () => void;
  stages: Stage[];
  interviewers: Interviewer[];
  viewer?: Viewer;
  onChanged: () => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [history, setHistory] = useState<HistoryEvent[] | null>(null);
  const [whatsApp, setWhatsApp] = useState<WaMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const [interviewerOpen, setInterviewerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);

  const load = useCallback(async () => {
    if (!candidateId) return;
    const [c, h, w] = await Promise.all([
      supabase.rpc("get_candidate", { p_id: candidateId }),
      supabase.rpc("candidate_history", { p_id: candidateId }),
      // Interviewer logins can't read WhatsApp messages (empty); before 0017_whatsapp.sql the table is missing (ignored).
      supabase
        .from("whatsapp_messages")
        .select("id, campaign, campaign_label, status, error, reply_text, replies, created_at, delivered_at, read_at, last_reply_at")
        .eq("candidate_id", candidateId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    setWhatsApp(w.error ? [] : ((w.data ?? []) as WaMessage[]));
    if (c.error || h.error) return setError((c.error ?? h.error)!.message);
    setError(null);
    setDetail(c.data as Detail);
    const events = h.data as HistoryEvent[];
    // Added by hand: show that entry instead of the generic "Added" one.
    setHistory(events.some((e) => e.kind === "candidate_added") ? events.filter((e) => e.kind !== "added") : events);
  }, [supabase, candidateId]);

  useEffect(() => {
    setDetail(null);
    setHistory(null);
    load();
  }, [load]);

  const [reschedSaving, setReschedSaving] = useState(false);
  async function toggleRescheduled() {
    if (!detail) return;
    setReschedSaving(true);
    const { error } = await supabase.rpc("set_rescheduled", { p_ids: [detail.id], p_value: !detail.rescheduled });
    setReschedSaving(false);
    if (error) return toast.error("Couldn't save", { description: error.message });
    toast.success(detail.rescheduled ? "Rescheduled removed" : "Marked Rescheduled");
    afterChange();
  }

  const [starSaving, setStarSaving] = useState(false);
  async function toggleStar() {
    if (!detail) return;
    setStarSaving(true);
    const { error } = await supabase.rpc("set_starred", { p_ids: [detail.id], p_value: !detail.starred });
    setStarSaving(false);
    if (error) return toast.error("Couldn't save the star", { description: /set_starred/.test(error.message) ? "Run 0026_starred.sql in Supabase first." : error.message });
    toast.success(detail.starred ? "Star removed" : "Starred: top person for sales");
    afterChange();
  }

  const afterChange = () => {
    load();
    onChanged();
  };

  return (
    <Dialog open={!!candidateId} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="max-w-2xl">
        {!detail && !error && (
          <div className="flex flex-1 items-center justify-center">
            <DialogTitle className="sr-only">Loading candidate</DialogTitle>
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          </div>
        )}
        {error && (
          <div className="p-6 text-sm text-red-700">
            <DialogTitle>Couldn&apos;t load this candidate</DialogTitle>
            {error}
          </div>
        )}
        {detail && (
          <>
            <div className="border-b px-6 py-4">
              <div className="flex flex-wrap items-center gap-2 pr-6">
                <StarButton on={!!detail.starred} onClick={() => !starSaving && void toggleStar()} size="size-5" />
                <DialogTitle className="text-xl">{detail.name}</DialogTitle>
                <Badge color={ROLE_COLORS[detail.role]}>{detail.role}</Badge>
              </div>
              <DialogDescription className="mt-1">
                {[detail.designation, detail.current_company].filter(Boolean).join(" at ") || detail.resume_headline || "—"}
              </DialogDescription>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge color={detail.stage_color} className="px-2.5 py-1 text-sm">{detail.stage_name}</Badge>
                {detail.tag_name && <Badge color={detail.tag_color} className="px-2.5 py-1 text-sm">Tag {detail.tag_name}</Badge>}
                {detail.source && detail.source !== "naukri" && (
                  <Badge color="#64748b" className="px-2.5 py-1 text-sm" title="Added from an uploaded file. The next Naukri upload with this mobile fills in the other details.">{sourceLabel(detail.source)}</Badge>
                )}
                {detail.interview_at && <Badge color="#0f766e" className="px-2.5 py-1 text-sm">1:1 {formatInterviewTime(detail.interview_at)}</Badge>}
                {detail.rescheduled && <Badge color={RESCHEDULED_COLOR} className="px-2.5 py-1 text-sm">Rescheduled</Badge>}
                {detail.starred && <Badge color="#d97706" className="px-2.5 py-1 text-sm">★ Starred</Badge>}
                {detail.interviewer_name && <Badge color={detail.interviewer_color} className="px-2.5 py-1 text-sm">{detail.interviewer_name}</Badge>}
                <span className="text-xs text-muted-foreground">in this stage since {formatDate(detail.stage_changed_at)}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setMoveOpen(true)}><ArrowRightLeft /> Move stage…</Button>
                {!viewer?.interviewerOnly && (
                  <Button size="sm" variant="outline" onClick={() => setInterviewerOpen(true)}><Users /> Interviewer…</Button>
                )}
                {stages.find((st) => st.id === detail.stage_id)?.requires_interviewer && (
                  <Button size="sm" variant="outline" disabled={reschedSaving} onClick={toggleRescheduled}>
                    {reschedSaving ? <Loader2 className="animate-spin" /> : <CalendarClock />}
                    {detail.rescheduled ? "Remove Rescheduled" : "Mark Rescheduled"}
                  </Button>
                )}
                {viewer?.isAdmin && (detail.role === "HOS" || detail.role === "ZBM") && (
                  <Button size="sm" variant="outline" onClick={() => setScheduleOpen(true)} title="Book a 1:1 with any interviewer at a free time (any stage)">
                    <CalendarPlus /> Schedule 1:1…
                  </Button>
                )}
                {viewer?.canSendEmail && (
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/mail/${detail.id}/assessment`}><Mail /> Assessment email</Link>
                  </Button>
                )}
                {detail.profile_url && (
                  <Button size="sm" variant="outline" asChild>
                    <a href={detail.profile_url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Naukri profile</a>
                  </Button>
                )}
                {viewer?.isAdmin && (
                  <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)}>
                    <Trash2 /> Delete…
                  </Button>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
              <Fields
                title="Contact"
                rows={[
                  ["Mobile", detail.primary_phone ?? <span className="text-red-600">no valid mobile — skipped in exports</span>],
                  ["Other phone", detail.alternate_phone],
                  ["Email", detail.email],
                  ["Other email", detail.alternate_email],
                ]}
              />
              <Fields
                title="Work"
                rows={[
                  ["Experience", detail.total_exp_text],
                  ["Annual salary", detail.salary_text],
                  ["Notice period", detail.notice_period],
                  ["Company", detail.current_company],
                  ["Designation", detail.designation],
                  ["Headline", detail.resume_headline],
                ]}
              />
              <Fields
                title="Location & personal"
                rows={[
                  ["Current location", detail.current_location],
                  ["Preferred locations", detail.preferred_locations],
                  ["Home town", detail.home_town],
                  ["Gender", detail.gender],
                  ["Date of birth", detail.dob ? formatDate(detail.dob) : null],
                ]}
              />
              <Fields
                title="Education"
                rows={[
                  ["UG", [detail.ug_degree, detail.ug_specialization, detail.ug_institute].filter(Boolean).join(" · ") || null],
                  ["PG", [detail.pg_degree, detail.pg_specialization, detail.pg_institute].filter(Boolean).join(" · ") || null],
                  ["Doctorate", detail.doctorate ? [detail.doctorate.degree, detail.doctorate.specialization, detail.doctorate.institute].filter(Boolean).join(" · ") : null],
                ]}
              />
              {Object.keys(detail.screening ?? {}).length > 0 && (
                <Fields title="Screening answers" rows={Object.entries(detail.screening).map(([q, a]) => [q, a.t])} wideLabel />
              )}
              <Fields
                title={!detail.source || detail.source === "naukri" ? "From Naukri" : "Record"}
                rows={[
                  ["Notes / comments", (detail as { naukri_comments?: string | null }).naukri_comments ?? null],
                  ["Source", detail.source && detail.source !== "naukri" ? sourceLabel(detail.source) : null],
                  ["Job title", detail.job_title],
                  ["Date of application", detail.applied_on ? formatDate(detail.applied_on) : null],
                  ["Naukri pipeline stage", detail.naukri_pipeline_stage],
                  ["Upload", detail.upload_file_name],
                  ["Added", `${formatDateTime(detail.created_at)}${detail.created_by_name ? ` by ${detail.created_by_name}` : ""}`],
                ]}
              />

              {whatsApp.length > 0 && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</h3>
                  <ul className="space-y-2">
                    {whatsApp.map((m) => (
                      <li key={m.id} className="rounded-lg border p-2.5 text-sm">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{m.campaign_label ?? m.campaign}</span>
                          <WhatsAppStatusBadge status={m.status} />
                        </div>
                        <p className="text-xs text-muted-foreground">
                          Sent {formatDateTime(m.created_at)}
                          {m.read_at ? ` · read ${formatDateTime(m.read_at)}` : m.delivered_at ? ` · delivered ${formatDateTime(m.delivered_at)}` : ""}
                        </p>
                        {m.status === "failed" && m.error && <p className="text-xs text-red-700">{m.error}</p>}
                        {m.reply_text && (
                          <p className="mt-1.5 rounded-lg bg-emerald-50 px-2 py-1 text-xs whitespace-pre-wrap text-emerald-950">
                            {m.reply_text}
                            <span className="block text-[11px] text-emerald-800/70">
                              {m.last_reply_at && formatDateTime(m.last_reply_at)}
                              {m.replies > 1 && ` · latest of ${m.replies} replies`}
                            </span>
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section>
                <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">History</h3>
                {!history ? (
                  <Loader2 className="size-4 animate-spin text-muted-foreground" />
                ) : (
                  <ol className="relative space-y-4 border-l pl-5">
                    {history.map((e, i) => {
                      const { title, note } = describeEvent(e);
                      const Icon = e.kind === "added" ? Upload : e.kind === "export" ? Download : e.kind === "interviewer_change" ? UserRound : e.kind === "tag_change" ? TagIcon : e.kind === "reschedule" ? CalendarClock : e.kind === "email_sent" ? Mail : e.kind === "whatsapp_sent" ? MessageCircle : e.kind === "whatsapp_reply" ? MessageSquareReply : ArrowRightLeft;
                      return (
                        <li key={i} className="relative">
                          <span
                            className={cn(
                              "absolute -left-[31px] flex size-5 items-center justify-center rounded-full border bg-card",
                              e.kind === "stage_change" && "border-primary text-primary",
                              (e.kind === "export" || e.kind === "whatsapp_sent" || e.kind === "whatsapp_reply") && "border-emerald-500 text-emerald-600",
                            )}
                          >
                            <Icon className="size-3" />
                          </span>
                          <p className="text-sm font-medium">{title}</p>
                          {note && <p className="text-xs text-muted-foreground">{note}</p>}
                          <p className="text-xs text-muted-foreground">
                            {formatDateTime(e.at)} · {e.user_name ?? (e.kind === "whatsapp_reply" ? "via AI Sensy" : "system")}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              <details className="rounded-md border p-3 text-sm">
                <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Original Naukri row
                </summary>
                <dl className="mt-2 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-4 gap-y-1 text-xs">
                  {Object.entries(detail.raw ?? {}).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="truncate text-muted-foreground" title={k}>{k}</dt>
                      <dd className="break-words">{v ?? "—"}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            </div>

            <MoveDialog
              open={moveOpen}
              onOpenChange={setMoveOpen}
              ids={[detail.id]}
              stages={stages}
              interviewers={interviewers}
              heading={`Move ${detail.name}`}
              viewer={viewer}
              onMoved={afterChange}
            />
            {viewer?.isAdmin && (
              <ScheduleDialog
                candidate={scheduleOpen ? { id: detail.id, name: detail.name } : null}
                onClose={() => setScheduleOpen(false)}
                onDone={() => {
                  setScheduleOpen(false);
                  afterChange();
                }}
              />
            )}
            <InterviewerDialog open={interviewerOpen} onOpenChange={setInterviewerOpen} ids={[detail.id]} interviewers={interviewers} onChanged={afterChange} />
            <DeleteDialog
              open={deleteOpen}
              onOpenChange={setDeleteOpen}
              ids={[detail.id]}
              onDeleted={() => {
                onChanged();
                onClose();
              }}
            />
          </>
        )}
      </SheetContent>
    </Dialog>
  );
}

function Fields({ title, rows, wideLabel }: { title: string; rows: [string, React.ReactNode][]; wideLabel?: boolean }) {
  const shown = rows.filter(([, v]) => v !== null && v !== undefined && v !== "");
  if (!shown.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
      <dl className={cn("grid gap-x-4 gap-y-1.5 text-sm", wideLabel ? "grid-cols-[minmax(0,3fr)_minmax(0,1fr)]" : "grid-cols-[9rem_minmax(0,1fr)]")}>
        {shown.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="break-words">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
