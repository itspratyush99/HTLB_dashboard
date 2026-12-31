"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, Check, CheckCircle2, ChevronDown, Clock, Loader2, BellRing, MessageCircle, RefreshCw, RotateCcw, UserX, Video, XCircle } from "lucide-react";
import { MarkUnmarkedDialog } from "@/components/sessions/mark-unmarked-dialog";
import { PulseCards } from "@/components/sessions/pulse-cards";
import { notMarkedCount } from "@/app/(app)/sessions/actions";
import { toast } from "sonner";
import type { Interviewer, Stage } from "@/lib/candidates/types";
import type { Viewer } from "@/lib/viewer";
import { rebook, refreshFromDaySchedule, setAutoBook, setOutcome, syncNow } from "@/app/(app)/one-one/actions";
import { CandidateDrawer } from "@/components/candidates/candidate-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { fitsHours, hasHours, type WorkingHours } from "@/lib/oneone/hours";
import { WorkingHoursPanel } from "./working-hours";
import { RealignPanel, type RealignHandle } from "./realign-panel";
import { RescheduleDialog } from "./reschedule-dialog";

export interface OneOneSession {
  id: string;
  candidate_id: string;
  role: "HOS" | "ZBM";
  candidate_name: string;
  phone: string | null;
  interviewer_id: number | null;
  start_at: string;
  end_at: string | null;
  join_url: string | null;
  outcome: "selected" | "rejected" | "no_show" | null;
  outcome_at: string | null;
  whatsapp_status: "waiting" | "sent" | "failed" | "skipped";
  whatsapp_error: string | null;
  source: "auto" | "rebook" | "linked";
  test_percentage: number | null;
  rebook_of?: string | null;
  /** With 0023_reschedule.sql. */
  reschedule_count?: number | null;
  whatsapp_kind?: "aligned" | "rescheduled" | "rebooked" | null;
  /** With 0024_reminders.sql. */
  reminder_status?: "sent" | "failed" | "skipped" | null;
  reminder_sent_at?: string | null;
  reminder_error?: string | null;
}

export interface AutoBookHost {
  id: number;
  name: string;
  color: string;
  is_active: boolean;
  dayschedule_user_id: number | null;
  auto_book: boolean;
  /** Zoom attached (Settings → Zoom). */
  zoom?: boolean;
}

export interface OneOneNumbers {
  interviewers: { id: number; name: string; color: string; booked: number; held: number; selected: number; rejected: number; no_show: number; no_outcome: number; loi_sent: number; loi_received: number }[];
  weeks: { week: string; interviewer_id: number | null; n: number }[];
  has_loi_received: boolean;
}

export interface OneOneRun {
  id: number;
  started_at: string;
  finished_at: string | null;
  trigger: string;
  summary: {
    ok?: boolean;
    error?: string;
    booked?: { name: string; role: string; at: string; interviewer: string | null; linked?: boolean }[];
    bookingErrors?: { name: string; error: string }[];
    bookingOff?: string;
    noSlot?: Record<string, number>;
    plan?: { toBook: number; noEmail: number };
    noEmail?: { name: string; role: string; percentage: number | null }[];
    tests?: Record<string, { moved: number; added: number; error?: string }>;
    whatsapp?: { sent: number; failed: number; waiting: number; held?: string };
    dsImport?: { seen: number; added: number; updated: number; movedToAligned: number; notInTracker: number; notInTrackerNames: string[]; errors: string[] };
  };
}

const IST = "Asia/Kolkata";
const dayKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: IST, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
const timeLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso)).toUpperCase();
const whenLabel = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: IST, day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true }).format(new Date(iso));

const OUTCOME: Record<NonNullable<OneOneSession["outcome"]>, { label: string; color: string }> = {
  selected: { label: "Selected", color: "#16a34a" },
  rejected: { label: "Rejected", color: "#dc2626" },
  no_show: { label: "No-show", color: "#6b7280" },
};

export function OneOneView(props: {
  sessions: OneOneSession[];
  stages: Stage[];
  interviewers: Interviewer[];
  viewer: Viewer;
  filter: number | "all" | null;
  myInterviewer: number | null;
  setupMissing: boolean;
  numbers: OneOneNumbers | null;
  runs: OneOneRun[];
  /** When each interviewer takes sessions (sessions outside them get a warning). */
  hours: WorkingHours;
  /** Candidates already past 1:1 Aligned: their earlier sessions don't wait for a button. */
  movedOn: string[];
  /** Admins only: who gets new automatic bookings. */
  autoBook: AutoBookHost[] | null;
  status: { bookingOn: boolean; whatsappOn: boolean; dayScheduleKey: boolean; sheetUrl: boolean; serviceKey: boolean };
}) {
  const { sessions, interviewers, viewer, filter, myInterviewer } = props;
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<string | null>(null);
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [tab, setTab] = useState<"sessions" | "numbers">("sessions");
  const [syncing, setSyncing] = useState(false);
  const ivName = (id: number | null) => interviewers.find((i) => i.id === id)?.name ?? "No interviewer";
  const ivColor = (id: number | null) => interviewers.find((i) => i.id === id)?.color ?? "#94a3b8";
  const showInterviewer = filter === "all";
  const realign = useRef<RealignHandle>(null);

  const [moving, setMoving] = useState<OneOneSession | null>(null);
  // Ticks every minute (past / upcoming labels stay right without a reload).
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  // Keeps the list in step with Day.Schedule: when the tab opens and every 2 minutes while it's open
  // (changes made on Day.Schedule itself show up without pressing Sync now).
  useEffect(() => {
    let live = true;
    const check = async () => {
      if (document.hidden) return;
      const r = await refreshFromDaySchedule();
      if (live && r.ok && r.changed > 0) router.refresh();
    };
    check();
    const t = setInterval(check, 120_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [router]);
  const today = dayKey(new Date().toISOString());
  const movedOn = useMemo(() => new Set(props.movedOn), [props.movedOn]);
  const { waiting, days } = useMemo(() => {
    const waiting: OneOneSession[] = [];
    const byDay = new Map<string, OneOneSession[]>();
    for (const s of sessions) {
      const k = dayKey(s.start_at);
      if (k < today) {
        // Earlier days: only the ones still without an outcome, for people not moved on since.
        if (!s.outcome && !movedOn.has(s.candidate_id)) waiting.push(s);
        continue;
      }
      byDay.set(k, [...(byDay.get(k) ?? []), s]);
    }
    return { waiting, days: [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)) };
  }, [sessions, today, movedOn]);

  const isOutside = (s: OneOneSession) => {
    const h = s.interviewer_id !== null ? props.hours.hosts[String(s.interviewer_id)] : undefined;
    return !s.outcome && new Date(s.start_at).getTime() > now && hasHours(h) && !fitsHours(h, new Date(s.start_at), s.end_at ? Math.round((Date.parse(s.end_at) - Date.parse(s.start_at)) / 60000) : 10);
  };
  const outsideCount = sessions.filter(isOutside).length;

  async function mark(s: OneOneSession, outcome: OneOneSession["outcome"]) {
    if (outcome && Date.parse(s.start_at) > Date.now() && !window.confirm(`${s.candidate_name}'s session is ${whenLabel(s.start_at)} and hasn't happened yet. Mark ${OUTCOME[outcome].label} anyway?`)) return;
    setBusy(s.id);
    const r = await setOutcome({ sessionId: s.id, outcome });
    setBusy(null);
    if (!r.ok) return toast.error("Not saved", { description: r.error });
    toast.success(outcome ? `${s.candidate_name}: ${OUTCOME[outcome].label}` : `${s.candidate_name}: back to 1:1 Aligned`, { description: `Moved to "${r.stage}".` });
    start(() => router.refresh());
  }

  async function doRebook(s: OneOneSession) {
    setBusy(s.id);
    const r = await rebook({ sessionId: s.id });
    setBusy(null);
    if (!r.ok) return toast.error("Couldn't rebook", { description: r.error });
    toast.success(`${s.candidate_name} rebooked`, { description: `${whenLabel(r.at)} with ${r.interviewer ?? "an interviewer"}. The "rebooked" WhatsApp with the Zoom link went out (9 am – 9 pm).` });
    start(() => router.refresh());
  }

  async function doSync() {
    setSyncing(true);
    const r = await syncNow();
    setSyncing(false);
    if (!r.ok) return toast.error("Sync failed", { description: r.error });
    const s = r.summary;
    const bits = [
      `${s.booked.length} booked`,
      s.bookingErrors.length ? `${s.bookingErrors.length} couldn't be booked` : null,
      s.plan?.noEmail ? `${s.plan.noEmail} without email` : null,
      s.noSlot ? `no free slot for ${Object.entries(s.noSlot).map(([k, v]) => `${v} ${k}`).join(", ")}` : null,
      `${s.whatsapp.sent} WhatsApp sent`,
      s.whatsapp.held ?? s.bookingOff ?? null,
      s.more ? "more to do: click again" : null,
    ].filter(Boolean);
    (s.ok ? toast.success : toast.error)("Sync done", { description: s.error ?? bits.join(" · ") });
    start(() => router.refresh());
  }

  const setWho = (v: string) => start(() => router.push(v ? `/one-one?who=${v}` : "/one-one"));

  if (props.setupMissing) {
    return (
      <section className="glass max-w-3xl rounded-3xl p-6 text-sm">
        <h2 className="text-lg font-semibold">One step left</h2>
        <p className="mt-2 text-muted-foreground">
          Run <code>supabase/migrations/0020_one_one.sql</code> in Supabase → SQL Editor, then reload this page. README → &quot;Automatic 1:1s&quot; has the rest of the setup.
        </p>
      </section>
    );
  }

  const lastRun = props.runs[0];
  return (
    <div className="grid gap-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        {!viewer.interviewerOnly && (
          <select
            aria-label="Whose sessions"
            className="h-9 rounded-full border border-black/10 bg-white/80 px-3 pr-8 text-sm"
            value={filter === null ? "" : String(filter)}
            onChange={(e) => setWho(e.target.value)}
          >
            {myInterviewer === null && filter === null && <option value="">Choose…</option>}
            {myInterviewer !== null && <option value={String(myInterviewer)}>My sessions ({ivName(myInterviewer)})</option>}
            <option value="all">Everyone</option>
            {interviewers
              .filter((i) => i.is_active && i.id !== myInterviewer)
              .map((i) => (
                <option key={i.id} value={String(i.id)}>{i.name}</option>
              ))}
          </select>
        )}
        {viewer.isAdmin && (
          <div className="inline-flex rounded-full bg-black/[0.05] p-0.5 text-xs">
            {(["sessions", "numbers"] as const).map((t) => (
              <button key={t} type="button" onClick={() => setTab(t)} className={cn("rounded-full px-3 py-1.5 font-medium", tab === t ? "bg-white shadow-sm" : "text-muted-foreground")}>
                {t === "sessions" ? "Sessions" : "Numbers"}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {lastRun && (
            <span title={lastRun.summary.error ?? undefined} className={cn(lastRun.summary.ok === false && "text-red-700")}>
              Last sync {whenLabel(lastRun.started_at)}
              {lastRun.summary.ok === false ? " (had a problem)" : ""}
            </span>
          )}
          {!viewer.interviewerOnly && (
            <Button size="sm" variant="outline" onClick={doSync} disabled={syncing || !props.status.serviceKey} title={props.status.sheetUrl ? "Reads the sheet, books, sends WhatsApps" : "Books and sends WhatsApps (the sheet is read by the 2-hourly Apps Script)"}>
              {syncing ? <Loader2 className="animate-spin" /> : <RefreshCw />} Sync now
            </Button>
          )}
        </div>
      </div>

      <NotMarkedBanner mine={viewer.interviewerOnly} />
      <PulseCards />

      {!viewer.interviewerOnly && (!props.status.bookingOn || !props.status.whatsappOn || !props.status.dayScheduleKey) && (
        <p className="flex items-start gap-2 rounded-2xl border border-amber-300/60 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            {!props.status.dayScheduleKey ? "DAYSCHEDULE_API_KEY isn't in Vercel yet, so nothing is booked. " : ""}
            {!props.status.bookingOn ? "Automatic booking is off. " : ""}
            {!props.status.whatsappOn ? "The 1:1 WhatsApp is off (messages wait until it's on). " : ""}
            {viewer.isAdmin ? <a className="font-medium underline" href="/settings?tab=oneone">Settings → 1:1</a> : "An admin can switch these on in Settings → 1:1."}
          </span>
        </p>
      )}

      {viewer.isAdmin && props.autoBook && tab === "sessions" && <AutoBookPanel hosts={props.autoBook} />}
      {viewer.isAdmin && props.autoBook && tab === "sessions" && <WorkingHoursPanel hours={props.hours} interviewers={props.autoBook} onSaved={() => realign.current?.check()} />}
      {viewer.isAdmin && props.autoBook && tab === "sessions" && <RealignPanel ref={realign} outsideCount={outsideCount} />}

      {tab === "numbers" && props.numbers ? (
        <Numbers numbers={props.numbers} interviewers={interviewers} />
      ) : (
        <>
          {waiting.length > 0 && (
            <DaySection title="Waiting for an outcome" subtitle={`${waiting.length} earlier session${waiting.length === 1 ? "" : "s"} with no button pressed yet`} tone="warn" collapsible>
              {waiting.map((s) => (
                <Row key={s.id} s={s} past showDate showInterviewer={showInterviewer} ivName={ivName} ivColor={ivColor} busy={busy === s.id || pending} onMark={mark} onRebook={doRebook} onReschedule={setMoving} onOpen={setDrawerId} />
              ))}
            </DaySection>
          )}
          {days.length === 0 && waiting.length === 0 && (
            <section className="glass rounded-3xl p-8 text-center text-sm text-muted-foreground">
              <CalendarClock className="mx-auto mb-2 size-6" />
              No upcoming sessions{filter !== "all" && filter !== null ? ` for ${ivName(filter)}` : ""}.
            </section>
          )}
          {days.map(([k, list]) => {
            const done = list.filter((s) => s.outcome).length;
            return (
              <DaySection
                key={k}
                title={k === today ? `Today · ${dayLabel(list[0].start_at)}` : dayLabel(list[0].start_at)}
                subtitle={`${list.length} session${list.length === 1 ? "" : "s"}${done ? ` · ${done} marked` : ""}`}
                tone={k === today ? "today" : undefined}
              >
                {list.map((s) => (
                  <Row
                    key={s.id}
                    s={s}
                    past={new Date(s.start_at).getTime() < now}
                    showInterviewer={showInterviewer}
                    ivName={ivName}
                    ivColor={ivColor}
                    busy={busy === s.id || pending}
                    onMark={mark}
                    onRebook={doRebook}
                    onReschedule={setMoving}
                    onOpen={setDrawerId}
                    outside={isOutside(s)}
                  />
                ))}
              </DaySection>
            );
          })}
          {viewer.isAdmin && props.runs.length > 0 && <Runs runs={props.runs} />}
        </>
      )}

      <RescheduleDialog
        session={moving ? { id: moving.id, candidate_name: moving.candidate_name, start_at: moving.start_at, interviewer: ivName(moving.interviewer_id) } : null}
        onClose={() => setMoving(null)}
        onDone={() => {
          setMoving(null);
          start(() => router.refresh());
        }}
      />
      <CandidateDrawer candidateId={drawerId} onClose={() => setDrawerId(null)} stages={props.stages} interviewers={interviewers} viewer={viewer} onChanged={() => router.refresh()} />
    </div>
  );
}

/** Admins: who gets new automatic 1:1s. Anyone not ticked (e.g. a new interviewer) gets none. */
function AutoBookPanel({ hosts }: { hosts: AutoBookHost[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<number | null>(null);
  async function toggle(h: AutoBookHost) {
    setBusy(h.id);
    const r = await setAutoBook({ id: h.id, on: !h.auto_book });
    setBusy(null);
    if (!r.ok) return toast.error("Not changed", { description: r.error });
    toast.success(h.auto_book ? `${r.name} won't get new automatic 1:1s` : `${r.name} now gets automatic 1:1s`);
    start(() => router.refresh());
  }
  const on = hosts.filter((h) => h.auto_book);
  return (
    <section className="glass flex flex-wrap items-center gap-x-3 gap-y-2 rounded-3xl px-4 py-3 text-sm sm:px-5">
      <span className="font-medium">New 1:1s are booked with</span>
      {hosts.map((h) => (
        <button
          key={h.id}
          type="button"
          disabled={busy !== null || pending}
          onClick={() => toggle(h)}
          aria-pressed={h.auto_book}
          title={h.auto_book ? `Click to stop automatic 1:1s for ${h.name}` : h.zoom ? `Click to give ${h.name} automatic 1:1s` : `${h.name} hasn't attached Zoom yet (Settings → Zoom)`}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors",
            h.auto_book ? "border-primary/30 bg-primary text-white" : "border-black/10 bg-white/60 text-muted-foreground hover:bg-white",
          )}
        >
          {busy === h.id ? <Loader2 className="size-3 animate-spin" /> : h.auto_book ? <Check className="size-3" /> : <span className="size-3 rounded-full border border-current" />}
          {h.name}
          {!h.zoom && <span className="rounded-full bg-amber-100 px-1.5 text-[10px] text-amber-900">no Zoom</span>}
        </button>
      ))}
      <span className="text-xs text-muted-foreground">
        {on.length ? "Only these get new bookings; anyone added later stays off until you switch them on." : "Nobody: automatic booking is paused."}
      </span>
    </section>
  );
}

function DaySection({ title, subtitle, tone, collapsible, children }: { title: string; subtitle: string; tone?: "today" | "warn"; collapsible?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(!collapsible);
  return (
    <section className={cn("glass overflow-hidden rounded-3xl", tone === "today" && "ring-2 ring-primary/30", tone === "warn" && "ring-1 ring-amber-400/50")}>
      <button
        type="button"
        disabled={!collapsible}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-baseline gap-3 border-b border-black/5 px-4 py-3 text-left sm:px-5"
      >
        <h2 className="text-base font-semibold">{title}</h2>
        <span className="text-xs text-muted-foreground">{subtitle}</span>
        {collapsible && <ChevronDown className={cn("ml-auto size-4 self-center transition-transform", open && "rotate-180")} />}
      </button>
      {open && <ul className="divide-y divide-black/5">{children}</ul>}
    </section>
  );
}

function Row({
  s,
  past,
  showDate,
  showInterviewer,
  ivName,
  ivColor,
  busy,
  onMark,
  onRebook,
  onReschedule,
  onOpen,
  outside,
}: {
  s: OneOneSession;
  outside?: boolean;
  past: boolean;
  showDate?: boolean;
  showInterviewer: boolean;
  ivName: (id: number | null) => string;
  ivColor: (id: number | null) => string;
  busy: boolean;
  onMark: (s: OneOneSession, o: OneOneSession["outcome"]) => void;
  onRebook: (s: OneOneSession) => void;
  onReschedule: (s: OneOneSession) => void;
  onOpen: (id: string) => void;
}) {
  const wa =
    s.whatsapp_status === "sent"
      ? { label: "WhatsApp sent", cls: "text-emerald-700" }
      : s.whatsapp_status === "failed"
        ? { label: `WhatsApp failed: ${s.whatsapp_error ?? ""}`, cls: "text-red-700" }
        : s.whatsapp_status === "waiting"
          ? { label: "WhatsApp waiting (sent in the day, once switched on)", cls: "text-amber-700" }
          : { label: s.source === "linked" ? "Booked by hand: no automatic WhatsApp" : "No WhatsApp", cls: "text-muted-foreground" };
  return (
    <li className={cn("grid items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-5", showDate ? "sm:grid-cols-[9rem_1fr_auto]" : "sm:grid-cols-[6.5rem_1fr_auto]", s.outcome && "bg-black/[0.015]")}>
      <div className="flex items-center gap-2 text-sm font-semibold tabular-nums">
        <Clock className="size-3.5 text-muted-foreground" />
        <span>{showDate ? whenLabel(s.start_at) : timeLabel(s.start_at)}</span>
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => onOpen(s.candidate_id)} className="truncate text-left font-medium hover:underline">
            {s.candidate_name}
          </button>
          <Badge>{s.role}</Badge>
          {s.test_percentage !== null && <span className="text-xs text-muted-foreground">{Math.round(Number(s.test_percentage))}%</span>}
          {s.source === "rebook" && <Badge color="#7c3aed">Rebooked</Badge>}
          {!!s.reschedule_count && <Badge color="#0369a1">Rescheduled{s.reschedule_count > 1 ? ` ×${s.reschedule_count}` : ""}</Badge>}
          {outside && (
            <span title="Outside this interviewer's working hours or in a break. Press Reschedule to move it." className="inline-flex">
              <Badge color="#dc2626">Outside hours</Badge>
            </span>
          )}
          {showInterviewer && <Badge color={ivColor(s.interviewer_id)}>{ivName(s.interviewer_id)}</Badge>}
          <span title={wa.label} className={cn("inline-flex", wa.cls)}>
            <MessageCircle className="size-3.5" />
          </span>
          {s.reminder_status && (
            <span
              title={
                s.reminder_status === "sent"
                  ? `Reminder sent${s.reminder_sent_at ? ` at ${timeLabel(s.reminder_sent_at)}` : ""}`
                  : s.reminder_status === "failed"
                    ? `Reminder failed: ${s.reminder_error ?? ""}`
                    : `No reminder: ${s.reminder_error ?? ""}`
              }
              className={cn("inline-flex", s.reminder_status === "sent" ? "text-emerald-700" : s.reminder_status === "failed" ? "text-red-700" : "text-muted-foreground")}
            >
              <BellRing className="size-3.5" />
            </span>
          )}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
          {s.phone && <a href={`tel:+91${s.phone}`} className="tabular-nums hover:underline">+91 {s.phone}</a>}
          {s.join_url ? (
            <a href={s.join_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
              <Video className="size-3.5" /> Join Zoom
            </a>
          ) : (
            <span>{past ? "No Zoom link saved" : "Zoom link coming"}</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
        {s.outcome ? (
          <>
            <Badge color={OUTCOME[s.outcome].color}>
              <Check className="mr-1 size-3" />
              {OUTCOME[s.outcome].label}
            </Badge>
            {s.outcome === "no_show" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => onRebook(s)} title="Book the next free slot and send the WhatsApp again">
                {busy ? <Loader2 className="animate-spin" /> : <CalendarClock />} Rebook
              </Button>
            )}
            <button type="button" disabled={busy} onClick={() => onMark(s, null)} className="rounded-full p-1.5 text-muted-foreground hover:bg-black/[0.05]" title="Undo">
              <RotateCcw className="size-3.5" />
            </button>
          </>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onMark(s, "selected")} className="hover:border-emerald-400 hover:text-emerald-800">
              <CheckCircle2 className="text-emerald-600" /> Selected
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onMark(s, "rejected")} className="hover:border-red-300 hover:text-red-800">
              <XCircle className="text-red-600" /> Rejected
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => onMark(s, "no_show")}>
              <UserX /> No-show
            </Button>
          </>
        )}
        {!s.outcome && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onReschedule(s)} title="Move this session to another free time" className={cn(outside && "border-red-300 text-red-800")}>
            <CalendarClock /> Reschedule
          </Button>
        )}
      </div>
    </li>
  );
}

function Numbers({ numbers, interviewers }: { numbers: OneOneNumbers; interviewers: Interviewer[] }) {
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "–");
  const weeks = [...new Set(numbers.weeks.map((w) => w.week))].sort().slice(-10);
  const max = Math.max(1, ...weeks.map((w) => numbers.weeks.filter((x) => x.week === w).reduce((a, x) => a + x.n, 0)));
  const ivs = numbers.interviewers;
  const color = (id: number | null) => interviewers.find((i) => i.id === id)?.color ?? "#94a3b8";
  const name = (id: number | null) => interviewers.find((i) => i.id === id)?.name ?? "No interviewer";
  const weekLabel = (w: string) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${w}T00:00:00Z`));
  return (
    <div className="grid gap-4">
      <section className="glass overflow-x-auto rounded-3xl p-4 sm:p-6">
        <h2 className="text-base font-semibold">Per interviewer</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Sessions booked through the tracker. &quot;Taken&quot; = the session time has passed or a button was pressed. LOI counts are people from these sessions now at LOI Sent
          {numbers.has_loi_received ? " / LOI Received" : ""} or later, with that interviewer.
        </p>
        <table className="mt-4 w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b border-black/5">
              <th className="py-2 font-medium">Interviewer</th>
              <th className="py-2 text-right font-medium">Taken</th>
              <th className="py-2 text-right font-medium">Selected</th>
              <th className="py-2 text-right font-medium">Rejected</th>
              <th className="py-2 text-right font-medium">No-show</th>
              <th className="py-2 text-right font-medium">Not marked</th>
              <th className="py-2 text-right font-medium">LOI sent</th>
              <th className="py-2 text-right font-medium" title="LOI sent ÷ sessions taken">LOI / sessions</th>
              {numbers.has_loi_received && <th className="py-2 text-right font-medium" title="LOI received ÷ LOI sent">LOI received</th>}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {ivs.length === 0 && (
              <tr>
                <td colSpan={9} className="py-6 text-center text-muted-foreground">No sessions yet.</td>
              </tr>
            )}
            {ivs.map((r) => (
              <tr key={r.id} className="border-b border-black/5 last:border-0">
                <td className="py-2"><Badge color={r.color}>{r.name}</Badge></td>
                <td className="py-2 text-right font-semibold">{r.held}</td>
                <td className="py-2 text-right">{r.selected}</td>
                <td className="py-2 text-right">{r.rejected}</td>
                <td className="py-2 text-right">{r.no_show} <span className="text-xs text-muted-foreground">({pct(r.no_show, r.held)})</span></td>
                <td className={cn("py-2 text-right", r.no_outcome > 0 && "text-amber-700")}>{r.no_outcome}</td>
                <td className="py-2 text-right">{r.loi_sent}</td>
                <td className="py-2 text-right">{pct(r.loi_sent, r.held)}</td>
                {numbers.has_loi_received && <td className="py-2 text-right">{r.loi_received} <span className="text-xs text-muted-foreground">({pct(r.loi_received, r.loi_sent)})</span></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="glass rounded-3xl p-4 sm:p-6">
        <h2 className="text-base font-semibold">Sessions taken per week</h2>
        <p className="mt-1 text-xs text-muted-foreground">Weeks start on Monday (IST). Hover a bar for the split.</p>
        {weeks.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">Nothing yet.</p>
        ) : (
          <>
            <div className="mt-4 flex h-44 items-end gap-2">
              {weeks.map((w) => {
                const parts = numbers.weeks.filter((x) => x.week === w);
                const total = parts.reduce((a, x) => a + x.n, 0);
                return (
                  <div key={w} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                    <span className="text-xs font-medium tabular-nums">{total}</span>
                    <div
                      className="flex w-full max-w-12 flex-col-reverse gap-[2px] overflow-hidden rounded-t-[4px]"
                      style={{ height: `${(total / max) * 100}%` }}
                      title={parts.map((p) => `${name(p.interviewer_id)}: ${p.n}`).join("\n")}
                    >
                      {parts.map((p) => (
                        <div key={String(p.interviewer_id)} style={{ flexGrow: p.n, background: color(p.interviewer_id) }} />
                      ))}
                    </div>
                    <span className="text-[11px] text-muted-foreground">{weekLabel(w)}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex flex-wrap gap-3 text-xs">
              {[...new Set(numbers.weeks.map((w) => w.interviewer_id))].map((id) => (
                <span key={String(id)} className="inline-flex items-center gap-1.5">
                  <span className="size-2.5 rounded-sm" style={{ background: color(id) }} /> {name(id)}
                </span>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function Runs({ runs }: { runs: OneOneRun[] }) {
  return (
    <section className="glass rounded-3xl p-4 text-sm sm:p-6">
      <h2 className="text-base font-semibold">Latest automatic syncs</h2>
      <ul className="mt-3 grid gap-2">
        {runs.map((r) => {
          const s = r.summary ?? {};
          const tests = Object.entries(s.tests ?? {})
            .map(([role, t]) => `${role}: ${t.moved} moved, ${t.added} added${t.error ? ` (${t.error})` : ""}`)
            .join(" · ");
          return (
            <li key={r.id} className="rounded-2xl border border-black/5 bg-white/40 px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{whenLabel(r.started_at)}</span>
                <Badge>{r.trigger === "button" ? "Sync now" : "Every 2 hours"}</Badge>
                {s.ok === false && <Badge color="#dc2626">Problem</Badge>}
                {!r.finished_at && <Badge color="#d97706">Didn&apos;t finish</Badge>}
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {[
                  tests || null,
                  s.dsImport ? `Day.Schedule: ${s.dsImport.added} new, ${s.dsImport.updated} updated${s.dsImport.movedToAligned ? `, ${s.dsImport.movedToAligned} moved to 1:1 Aligned` : ""}${s.dsImport.notInTracker ? `, ${s.dsImport.notInTracker} not in the tracker (${s.dsImport.notInTrackerNames.slice(0, 5).join(", ")})` : ""}${s.dsImport.errors.length ? ` (${s.dsImport.errors[0]})` : ""}` : null,
                  `${s.booked?.length ?? 0} booked`,
                  s.bookingErrors?.length ? `${s.bookingErrors.length} failed: ${s.bookingErrors.map((e) => `${e.name} (${e.error})`).join("; ")}` : null,
                  s.plan?.noEmail ? `${s.plan.noEmail} without email: ${(s.noEmail ?? []).slice(0, 8).map((x) => x.name).join(", ")}${(s.noEmail?.length ?? 0) > 8 ? "…" : ""}` : null,
                  s.whatsapp ? `WhatsApp ${s.whatsapp.sent} sent, ${s.whatsapp.failed} failed, ${s.whatsapp.waiting} waiting` : null,
                  s.noSlot ? `No free time in the next 10 days: ${Object.entries(s.noSlot).map(([k, v]) => `${v} ${k}`).join(", ")} waiting (open more working hours, or switch on / attach Zoom for more interviewers)` : null,
                  s.whatsapp?.held ?? null,
                  s.bookingOff ?? null,
                  s.error ?? null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Past sessions (last 30 days) nobody marked yet: the Sessions numbers need them marked. */
function NotMarkedBanner({ mine }: { mine: boolean }) {
  const [n, setN] = useState(0);
  const [open, setOpen] = useState(false);
  const refresh = () => {
    notMarkedCount().then((r) => r.ok && setN(r.count));
  };
  useEffect(refresh, []);
  return (
    <>
      {n > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300/60 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="flex-1">
            <b>{n}</b> past session{n === 1 ? "" : "s"} {mine ? "of yours " : ""}not marked yet (last 30 days). Mark them so the{" "}
            <a className="font-medium underline" href="/sessions">
              Sessions
            </a>{" "}
            numbers are right.
          </span>
          <Button size="sm" onClick={() => setOpen(true)}>
            Mark them now
          </Button>
        </div>
      )}
      <MarkUnmarkedDialog open={open} onClose={() => setOpen(false)} onDone={refresh} />
    </>
  );
}
