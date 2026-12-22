"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@/lib/naukri/types";
import type { OneOneSettings } from "@/lib/oneone/settings";
import { importDayScheduleHistory, saveHosts, saveOneOneSettings, sendOneOneTest } from "@/app/(app)/one-one/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface OneOneSettingsData {
  settings: OneOneSettings;
  ready: boolean; // 0020_one_one.sql has run
  hosts: { id: number; name: string; is_active: boolean; dayschedule_user_id: number | null; profile_id: string | null; auto_book: boolean }[];
  team: { id: string; full_name: string }[];
  env: { dayschedule: boolean; aisensy: boolean; service: boolean; secret: boolean; sheetUrl: boolean };
  syncUrl: string;
}

const PARAM_TOKENS = [
  { token: "{first_name}", label: "First name" },
  { token: "{name}", label: "Full name" },
  { token: "{date_full}", label: "Date (16 Dec 2026)" },
  { token: "{time_short}", label: "Time (2:30 PM)" },
  { token: "{date}", label: "Date (Thu, 17 Dec)" },
  { token: "{day}", label: "Day (Thursday)" },
  { token: "{time}", label: "Time (3:30 PM IST)" },
  { token: "{link}", label: "Zoom link" },
  { token: "{interviewer}", label: "Interviewer" },
  { token: "{role}", label: "Role (ZBM / HOS)" },
];
const selectCls = "h-9 rounded-lg border border-black/10 bg-white/80 px-2 pr-8 text-sm";

function Panel({ title, description, children }: { title: string; description: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="glass max-w-4xl rounded-3xl p-4 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <div className="mt-1 text-sm text-muted-foreground">{description}</div>
      <div className="mt-5">{children}</div>
    </section>
  );
}

const toLocalInput = (iso: string) => {
  // datetime-local in IST
  const d = new Date(Date.parse(iso) + 330 * 60_000);
  return d.toISOString().slice(0, 16);
};
const fromLocalInput = (v: string) => `${v}:00+05:30`;

export function OneOneSettingsPanel({ data }: { data: OneOneSettingsData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [s, setS] = useState<OneOneSettings>(data.settings);
  const [hosts, setHosts] = useState(data.hosts);
  const [saving, setSaving] = useState(false);
  const [testMobile, setTestMobile] = useState("");
  const [testing, setTesting] = useState<string | null>(null);
  const dirty = JSON.stringify(s) !== JSON.stringify(data.settings);
  const hostsDirty = JSON.stringify(hosts) !== JSON.stringify(data.hosts);

  if (!data.ready) {
    return (
      <Panel title="Automatic 1:1s" description="Run supabase/migrations/0020_one_one.sql in Supabase → SQL Editor first, then reload.">
        <span />
      </Panel>
    );
  }

  const set = (patch: Partial<OneOneSettings>) => setS((x) => ({ ...x, ...patch }));
  const setCamp = (role: Role, patch: Partial<OneOneSettings["campaigns"][Role]>) => setS((x) => ({ ...x, campaigns: { ...x.campaigns, [role]: { ...x.campaigns[role], ...patch } } }));

  async function save() {
    if (s.campaigns.HOS.params.some((p) => !p.trim()) || s.campaigns.ZBM.params.some((p) => !p.trim())) return toast.error("A template value is empty.");
    setSaving(true);
    const r = await saveOneOneSettings(s);
    setSaving(false);
    if (!r.ok) return toast.error("Not saved", { description: r.error });
    toast.success("1:1 settings saved");
    start(() => router.refresh());
  }
  async function saveH() {
    setSaving(true);
    const r = await saveHosts(hosts.map((h) => ({ id: h.id, dayschedule_user_id: h.dayschedule_user_id, profile_id: h.profile_id, auto_book: h.auto_book })));
    setSaving(false);
    if (!r.ok) return toast.error("Not saved", { description: r.error });
    toast.success("Interviewers saved");
    start(() => router.refresh());
  }
  async function test(role: Role, kind: "aligned" | "rebooked" | "rescheduled" | "reminder" = "aligned") {
    if (dirty) return toast.error("Save the settings first.");
    setTesting(kind === "aligned" ? role : `${role}-${kind}`);
    const r = await sendOneOneTest({ role, mobile: testMobile, kind });
    setTesting(null);
    if (r.ok) toast.success(`Test sent to ${r.to}`, { description: "With your name, tomorrow 11 AM and a sample Zoom link." });
    else toast.error("Test not sent", { description: r.error });
  }

  const env = (ok: boolean, name: string, what: string) => (
    <li className="flex items-start gap-2">
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : <X className="mt-0.5 size-4 shrink-0 text-red-600" />}
      <span>
        <code className="text-xs font-semibold">{name}</code> <span className="text-muted-foreground">: {what}</span>
        {!ok && <b className="text-red-700"> Missing</b>}
      </span>
    </li>
  );

  return (
    <div className="grid gap-4">
      <Panel
        title="Automatic 1:1s"
        description={
          <>
            Every 2 hours the Apps Script on the portal&apos;s sheet sends the test results here. Everyone who submitted after the cut-off with the mark or more, and has an email, gets the
            next free Day.Schedule slot (Day.Schedule emails them right away), moves to <b>1:1 Aligned</b> with that interviewer, and gets the WhatsApp in the day. People
            without an email are listed in the sync report, not booked. README → &quot;Automatic 1:1s&quot; has the setup.
          </>
        }
      >
        <ul className="mb-5 grid gap-1.5 text-sm">
          {env(data.env.service, "SUPABASE_SERVICE_ROLE_KEY", "lets the sync work without a login")}
          {env(data.env.secret, "ONEONE_SYNC_SECRET", "the shared secret the Apps Script sends")}
          {env(data.env.dayschedule, "DAYSCHEDULE_API_KEY", "Day.Schedule → Settings → API keys")}
          {env(data.env.aisensy, "AISENSY_API_KEY", "already used by the WhatsApp page")}
          {env(data.env.sheetUrl, "ONEONE_SHEET_URL", "the Apps Script web app link, for the Sync now button")}
          <li className="text-xs text-muted-foreground">
            The Apps Script calls <code>{data.syncUrl}</code>
          </li>
        </ul>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1 text-xs font-medium sm:col-span-2">
            New 1:1s are made with
            <select
              className="h-9 w-full max-w-md rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal"
              value={s.provider}
              onChange={(e) => set({ provider: e.target.value === "zoom" ? "zoom" : "dayschedule" })}
            >
              <option value="dayschedule">Day.Schedule (as before)</option>
              <option value="zoom">Zoom, in-house (each interviewer&apos;s own Zoom; Settings → Zoom)</option>
            </select>
            <span className="font-normal text-muted-foreground">
              Switch to Zoom once your Zoom is attached and a test meeting worked (Settings → Zoom → Test meeting). In-house: the tracker finds the next free time in the working hours and makes the meeting in that interviewer&apos;s Zoom; the WhatsApp carries the link.
              Sessions already booked on Day.Schedule keep their links and finish as before.
            </span>
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-primary" checked={s.bookingOn} onChange={(e) => set({ bookingOn: e.target.checked })} />
            Book 1:1s automatically
          </label>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="size-4 accent-primary" checked={s.whatsappOn} onChange={(e) => set({ whatsappOn: e.target.checked })} />
            Send the &quot;1:1 aligned&quot; WhatsApp
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Lowest test score that gets a 1:1 (%)
            <Input type="number" min={0} max={100} value={s.minPercent} onChange={(e) => set({ minPercent: Number(e.target.value) })} className="w-28" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Only people who submitted after (IST)
            <Input type="datetime-local" value={toLocalInput(s.since)} onChange={(e) => e.target.value && set({ since: fromLocalInput(e.target.value) })} className="w-60" />
            <span className="font-normal text-muted-foreground">Everyone before this already has (or had) a session and is left alone.</span>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Earliest start after booking (minutes)
            <Input type="number" min={0} value={s.leadMinutes} onChange={(e) => set({ leadMinutes: Number(e.target.value) })} className="w-28" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Reminder before the session (minutes)
            <Input type="number" min={15} max={180} value={s.reminderMinutes} onChange={(e) => set({ reminderMinutes: Number(e.target.value) })} className="w-28" />
            <span className="font-normal text-muted-foreground">One WhatsApp per session with the time and Zoom link (checked every 10 minutes).</span>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            WhatsApp sending hours (IST)
            <span className="flex items-center gap-2">
              <Input type="number" min={0} max={23} value={s.sendFromHour} onChange={(e) => set({ sendFromHour: Number(e.target.value) })} className="w-20" />
              to
              <Input type="number" min={1} max={24} value={s.sendToHour} onChange={(e) => set({ sendToHour: Number(e.target.value) })} className="w-20" />
            </span>
            <span className="font-normal text-muted-foreground">Bookings made at night get their message at the start of these hours.</span>
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Day.Schedule event: HOS
            <Input inputMode="numeric" value={s.resources.HOS} onChange={(e) => set({ resources: { ...s.resources, HOS: Number(e.target.value) || 0 } })} className="w-36 font-mono" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Day.Schedule event: ZBM
            <Input inputMode="numeric" value={s.resources.ZBM} onChange={(e) => set({ resources: { ...s.resources, ZBM: Number(e.target.value) || 0 } })} className="w-36 font-mono" />
          </label>
        </div>
      </Panel>

      <Panel
        title="1:1 WhatsApp"
        description={
          <>
            In AI Sensy make one API campaign per role with your approved &quot;1:1 aligned&quot; template (Campaigns → + Launch → API Campaign → Set live), type its exact name
            here and fill each <code>{"{{1}}"}</code>, <code>{"{{2}}"}</code>… in order. Messages wait (nothing is lost) while this is empty or switched off.
          </>
        }
      >
        <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Test number</span>
          <Input className="h-9 w-40" inputMode="numeric" placeholder="your mobile" value={testMobile} onChange={(e) => setTestMobile(e.target.value)} />
          <span className="text-xs text-muted-foreground">For Send test only; not saved.</span>
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {(["HOS", "ZBM"] as const).map((role) => {
            const c = s.campaigns[role];
            return (
              <div key={role} className="grid gap-3 rounded-2xl border border-black/10 bg-white/50 p-3">
                <label className="grid gap-1 text-xs font-medium">
                  {role}: AI Sensy API campaign name
                  <Input value={c.campaign} onChange={(e) => setCamp(role, { campaign: e.target.value })} placeholder="exactly as in AI Sensy" className="font-mono text-xs" />
                  <span className="font-normal text-muted-foreground">With the template htlb_1on1_aligned_{role === "HOS" ? "hos_final" : "zbm_final_"}.</span>
                </label>
                <label className="grid gap-1 text-xs font-medium">
                  After &quot;Rebook&quot; (optional)
                  <Input value={c.rebookCampaign} onChange={(e) => setCamp(role, { rebookCampaign: e.target.value })} placeholder="campaign with the …_rebooked template" className="font-mono text-xs" />
                  <span className="font-normal text-muted-foreground">Empty = the campaign above is used for rebooked people too.</span>
                </label>
                <label className="grid gap-1 text-xs font-medium">
                  After &quot;Reschedule&quot; (optional)
                  <Input value={c.rescheduleCampaign} onChange={(e) => setCamp(role, { rescheduleCampaign: e.target.value })} placeholder={`campaign with htlb_1on1_${role.toLowerCase()}_rescheduled`} className="font-mono text-xs" />
                  <span className="font-normal text-muted-foreground">Sent when a session moves to another time (Reschedule button, working hours, or moved on Day.Schedule). Empty = the campaign above.</span>
                </label>
                <label className="grid gap-1 text-xs font-medium">
                  Reminder before the session (optional)
                  <Input value={c.reminderCampaign} onChange={(e) => setCamp(role, { reminderCampaign: e.target.value })} placeholder={`campaign with htlb_1on1_${role.toLowerCase()}_reminder`} className="font-mono text-xs" />
                  <span className="font-normal text-muted-foreground">Template values: first name, time, Zoom link. Empty = no reminder.</span>
                </label>
                <label className="grid gap-1 text-xs font-medium">
                  Header image link
                  <Input value={c.mediaUrl} onChange={(e) => setCamp(role, { mediaUrl: e.target.value })} placeholder="https://… (the image itself)" className="font-mono text-xs" />
                  {c.mediaUrl && <span className="truncate font-normal text-muted-foreground">{decodeURIComponent(c.mediaUrl.split("/").pop() ?? "")}</span>}
                </label>
                <div className="grid gap-1.5">
                  <span className="text-xs font-medium">Template values</span>
                  {c.params.map((p, k) => {
                    const kind = PARAM_TOKENS.some((t) => t.token === p) ? p : "fixed";
                    return (
                      <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
                        <code className="w-10 text-xs">{`{{${k + 1}}}`}</code>
                        <select className={selectCls} value={kind} onChange={(e) => setCamp(role, { params: c.params.map((x, m) => (m === k ? (e.target.value === "fixed" ? "" : e.target.value) : x)) })}>
                          {PARAM_TOKENS.map((t) => (
                            <option key={t.token} value={t.token}>{t.label}</option>
                          ))}
                          <option value="fixed">Fixed text…</option>
                        </select>
                        {kind === "fixed" && (
                          <Input className="h-9 max-w-48" value={p} onChange={(e) => setCamp(role, { params: c.params.map((x, m) => (m === k ? e.target.value : x)) })} />
                        )}
                        <button type="button" className="text-xs text-muted-foreground hover:text-red-700" onClick={() => setCamp(role, { params: c.params.filter((_, m) => m !== k) })}>
                          Remove
                        </button>
                      </div>
                    );
                  })}
                  <button type="button" className="justify-self-start text-xs text-primary hover:underline" onClick={() => setCamp(role, { params: [...c.params, "{first_name}"] })}>
                    + Add {`{{${c.params.length + 1}}}`}
                  </button>
                </div>
                <div className="flex items-center gap-2 border-t border-black/5 pt-2">
                  <Button size="sm" variant="outline" disabled={!c.campaign || !data.env.aisensy || testing !== null || !testMobile.trim()} onClick={() => test(role)}>
                    {testing === role ? <Loader2 className="animate-spin" /> : <Send />} Send test
                  </Button>
                  {c.rebookCampaign && (
                    <Button size="sm" variant="ghost" disabled={!data.env.aisensy || testing !== null || !testMobile.trim()} onClick={() => test(role, "rebooked")}>
                      {testing === `${role}-rebooked` ? <Loader2 className="animate-spin" /> : <Send />} Test rebook
                    </Button>
                  )}
                  {c.rescheduleCampaign && (
                    <Button size="sm" variant="ghost" disabled={!data.env.aisensy || testing !== null || !testMobile.trim()} onClick={() => test(role, "rescheduled")}>
                      {testing === `${role}-rescheduled` ? <Loader2 className="animate-spin" /> : <Send />} Test reschedule
                    </Button>
                  )}
                  {c.reminderCampaign && (
                    <Button size="sm" variant="ghost" disabled={!data.env.aisensy || testing !== null || !testMobile.trim()} onClick={() => test(role, "reminder")}>
                      {testing === `${role}-reminder` ? <Loader2 className="animate-spin" /> : <Send />} Test reminder
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div className="mt-4 flex items-center gap-2">
          <Button onClick={save} disabled={!dirty || saving || pending}>
            {(saving || pending) && <Loader2 className="animate-spin" />} Save 1:1 settings
          </Button>
          {dirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
        </div>
      </Panel>

      <Panel
        title="Interviewers on Day.Schedule"
        description="Who gets new automatic 1:1s (only the ones ticked; anyone added later starts unticked), which Day.Schedule host each interviewer is, and which login sees their sessions on the 1:1 Aligned tab. Interviewer-only logins always see their own. Sessions someone books by hand on Day.Schedule are still linked, whoever the host is."
      >
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-2 font-medium">Interviewer</th>
              <th className="pb-2 font-medium">Gets new 1:1s</th>
              <th className="pb-2 font-medium">Day.Schedule host id</th>
              <th className="pb-2 font-medium">Login</th>
            </tr>
          </thead>
          <tbody>
            {hosts.map((h, i) => (
              <tr key={h.id} className="border-t border-black/5">
                <td className="py-2">
                  {h.name}
                  {!h.is_active && <span className="text-xs text-muted-foreground"> (removed)</span>}
                </td>
                <td className="py-2">
                  <input
                    type="checkbox"
                    aria-label={`Automatic 1:1s for ${h.name}`}
                    className="size-4 accent-primary"
                    checked={h.auto_book}
                    disabled={!h.is_active}
                    onChange={(e) => setHosts((l) => l.map((x, j) => (j === i ? { ...x, auto_book: e.target.checked } : x)))}
                  />
                </td>
                <td className="py-2">
                  <Input
                    inputMode="numeric"
                    className="h-9 w-32 font-mono"
                    placeholder="none"
                    value={h.dayschedule_user_id ?? ""}
                    onChange={(e) => setHosts((l) => l.map((x, j) => (j === i ? { ...x, dayschedule_user_id: e.target.value.trim() ? Number(e.target.value.replace(/\D/g, "")) || null : null } : x)))}
                  />
                </td>
                <td className="py-2">
                  <select className={selectCls} value={h.profile_id ?? ""} onChange={(e) => setHosts((l) => l.map((x, j) => (j === i ? { ...x, profile_id: e.target.value || null } : x)))}>
                    <option value="">Not linked</option>
                    {data.team.map((p) => (
                      <option key={p.id} value={p.id}>{p.full_name}</option>
                    ))}
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-4 flex items-center gap-2">
          <Button onClick={saveH} disabled={!hostsDirty || saving || pending}>
            {(saving || pending) && <Loader2 className="animate-spin" />} Save interviewers
          </Button>
          {hostsDirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
        </div>
      </Panel>
      <HistoryImport />
    </div>
  );
}

type ImportTotals = { seen: number; added: number; updated: number; movedToAligned: number; notInTracker: { name: string; role: string | null; at: string }[]; errors: string[] };

/** Brings every 1:1 session on Day.Schedule (history and upcoming) into the tracker. */
function HistoryImport() {
  const router = useRouter();
  const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const ahead = new Date(Date.now() + (330 + 21 * 24 * 60) * 60_000).toISOString().slice(0, 10);
  const [from, setFrom] = useState("2026-11-01");
  const [to, setTo] = useState(ahead);
  const [running, setRunning] = useState(false);
  const [totals, setTotals] = useState<ImportTotals | null>(null);

  async function run() {
    setRunning(true);
    const sum: ImportTotals = { seen: 0, added: 0, updated: 0, movedToAligned: 0, notInTracker: [], errors: [] };
    setTotals({ ...sum });
    let offset = 0;
    for (let i = 0; i < 60; i++) {
      const r = await importDayScheduleHistory({ from, to, offset });
      if (!r.ok) {
        toast.error("Import stopped", { description: r.error });
        break;
      }
      sum.seen += r.summary.seen;
      sum.added += r.summary.added;
      sum.updated += r.summary.updated;
      sum.movedToAligned += r.summary.movedToAligned;
      sum.notInTracker.push(...r.summary.notInTracker);
      sum.errors.push(...r.summary.errors);
      setTotals({ ...sum, notInTracker: [...sum.notInTracker], errors: [...sum.errors] });
      offset = r.offset;
      if (r.done) {
        toast.success("Day.Schedule import done", { description: `${sum.added} sessions added, ${sum.updated} updated.` });
        break;
      }
    }
    setRunning(false);
    router.refresh();
  }

  return (
    <Panel
      title="Day.Schedule history"
      description={
        <>
          Brings every 1:1 session on Day.Schedule into the tracker, also the ones booked by hand: with its interviewer, cancelled ones marked, and Day.Schedule&apos;s
          no-shows as No-show. Upcoming sessions move the person to 1:1 Aligned. Nothing is booked or sent. Safe to run again. (Every 2-hour sync already does this for the
          last 2 days and the next 3 weeks.)
        </>
      }
    >
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-xs font-medium">
          From
          <Input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} className="w-44" />
        </label>
        <label className="grid gap-1 text-xs font-medium">
          To
          <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} className="w-44" />
        </label>
        <Button onClick={run} disabled={running || !from || !to}>
          {running && <Loader2 className="animate-spin" />} Import from Day.Schedule
        </Button>
        <span className="text-xs text-muted-foreground">Today is {today}.</span>
      </div>
      {totals && (
        <div className="mt-4 grid gap-2 text-sm">
          <p>
            {running ? "Working… " : ""}
            <b>{totals.seen}</b> sessions read · <b>{totals.added}</b> added · <b>{totals.updated}</b> already there (updated) · <b>{totals.movedToAligned}</b> moved to 1:1 Aligned
          </p>
          {totals.notInTracker.length > 0 && (
            <details className="text-xs">
              <summary className="cursor-pointer text-amber-800">
                {totals.notInTracker.length} not found in the tracker (different mobile, email and name), so not added
              </summary>
              <ul className="mt-1 max-h-48 overflow-auto text-muted-foreground">
                {totals.notInTracker.map((x, i) => (
                  <li key={i}>
                    {x.name} · {x.role ?? "?"} · {new Date(x.at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {totals.errors.length > 0 && <p className="text-xs text-red-700">{totals.errors.slice(0, 5).join(" · ")}</p>}
        </div>
      )}
    </Panel>
  );
}
