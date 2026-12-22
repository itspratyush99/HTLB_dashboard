"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, ExternalLink, FlaskConical, Loader2, Plug, Trash2, Video } from "lucide-react";
import { toast } from "sonner";
import { attachZoom, deleteTestMeeting, removeZoom, testZoomMeeting, zoomStatus, type ZoomStatus } from "@/app/(app)/zoom/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const when = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso)) : "";

const SCOPES = [
  ["Create a meeting for a user", "meeting:write:meeting:admin"],
  ["Update a meeting", "meeting:update:meeting:admin"],
  ["Delete a meeting", "meeting:delete:meeting:admin"],
  ["View a meeting", "meeting:read:meeting:admin"],
  ["View a user", "user:read:user:admin"],
];

/** The steps, written for someone who has never made a Zoom app. */
function Guide({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <section className="glass rounded-3xl">
      <button type="button" onClick={onToggle} className="flex w-full items-center gap-3 px-5 py-4 text-left">
        <span className="grid size-9 place-items-center rounded-2xl bg-primary/10 text-primary">
          <Video className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block font-semibold">New here? Set up your Zoom in 6 steps (about 5 minutes)</span>
          <span className="block text-xs text-muted-foreground">Once, per interviewer. Your 1:1s are then made as meetings in your own Zoom, with your link.</span>
        </span>
        <ChevronDown className={cn("ml-auto size-4 shrink-0 transition-transform", open && "rotate-180")} />
      </button>
      {open && (
        <ol className="grid gap-4 border-t border-black/5 px-5 py-5 text-sm">
          <li>
            <b>1. Open Zoom&apos;s developer page.</b> Go to{" "}
            <a href="https://marketplace.zoom.us/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary underline">
              marketplace.zoom.us <ExternalLink className="size-3" />
            </a>{" "}
            and log in with <b>your own</b> Zoom account (the one you take interviews on). At the bottom left click <b>Developers – Build on Zoom&apos;s platform</b>.
          </li>
          <li>
            <b>2. Make the app.</b> Click <b>Build App</b> (or Develop → Build App), choose <b>Server-to-Server OAuth App</b>, click <b>Create</b> and name it <code>HTLB Tracker</code>.
          </li>
          <li>
            <b>3. Information.</b> Company name <code>HTLB Systems</code>, your name and email. Click <b>Continue</b>. On <b>Feature</b>, leave everything off and click <b>Continue</b>.
          </li>
          <li>
            <b>4. Scopes.</b> Click <b>+ Add scopes</b>. Under <b>Meeting</b> tick the first four below, under <b>User</b> tick the last one, then <b>Done</b>:
            <ul className="mt-2 grid gap-1 sm:grid-cols-2">
              {SCOPES.map(([label, id]) => (
                <li key={id} className="rounded-xl bg-black/[0.03] px-3 py-1.5">
                  {label} <code className="text-xs text-muted-foreground">{id}</code>
                </li>
              ))}
            </ul>
            <span className="mt-2 block text-xs text-muted-foreground">
              Zoom may add a &quot;:master&quot; copy of each and tick it as Optional: that&apos;s fine. In <b>Scope description</b> write: &quot;Used by HTLB&apos;s internal tracker to create, move and delete our own 1:1 interview meetings.&quot;
            </span>
          </li>
          <li>
            <b>5. Activate.</b> Click <b>Continue</b>, then <b>Activate your app</b>. It should say &quot;Your app is activated on the account&quot;.
          </li>
          <li>
            <b>6. Attach it here.</b> Open <b>App Credentials</b> in the Zoom app and copy the <b>Account ID</b>, <b>Client ID</b> and <b>Client Secret</b> into the form below, with the email you log in to Zoom with. Press <b>Test &amp; attach</b>: the tracker checks them and makes (and deletes) a test meeting.
            <span className="mt-2 block rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Never send these three values by chat, email or screenshot. Paste them only here: the secret is stored encrypted and nobody, admins included, can read it back. Ignore the <b>Secret Token</b>: it isn&apos;t needed.
            </span>
          </li>
        </ol>
      )}
    </section>
  );
}

/** Makes a real meeting in this Zoom (no candidate, no booking) so you can join it and check everything. */
function TestMeeting({ item }: { item: ZoomStatus }) {
  const [mins, setMins] = useState(15);
  const [mobile, setMobile] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ meetingId: string; joinUrl: string; start: string } | null>(null);

  async function make() {
    setBusy(true);
    const r = await testZoomMeeting({ interviewerId: item.id, minutesFromNow: mins, mobile });
    setBusy(false);
    if (!r.ok) return toast.error("Test meeting not made", { description: r.error });
    setMade(r);
    toast.success("Test meeting made", { description: `It's in ${item.name}'s Zoom now.${r.whatsapp ? ` WhatsApp: ${r.whatsapp}` : ""}` });
  }
  async function remove() {
    if (!made) return;
    setBusy(true);
    const r = await deleteTestMeeting({ interviewerId: item.id, meetingId: made.meetingId });
    setBusy(false);
    if (!r.ok) return toast.error("Not deleted", { description: r.error });
    setMade(null);
    toast.success("Test meeting deleted");
  }

  return (
    <div className="mt-4 grid gap-3 rounded-2xl bg-black/[0.03] p-3 text-sm">
      <p className="text-xs text-muted-foreground">
        <b>Test it first.</b> Makes one real meeting in this Zoom (no candidate, no booking). Then: check it shows in your Zoom app, open the join link on your phone as if you were a
        candidate, start it from Zoom, and delete it here. Add your own mobile to also get the 1:1 WhatsApp with this link.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-xs font-medium">
          Starts in (minutes)
          <Input type="number" min={2} max={1440} value={mins} onChange={(e) => setMins(Number(e.target.value))} className="h-8 w-24" />
        </label>
        <label className="grid gap-1 text-xs font-medium">
          Your mobile (optional)
          <Input value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="98xxxxxxxx" className="h-8 w-40" />
        </label>
        <Button size="sm" variant="outline" onClick={make} disabled={busy || !!made}>
          {busy && !made ? <Loader2 className="animate-spin" /> : <FlaskConical />} Make test meeting
        </Button>
      </div>
      {made && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white/80 p-2.5">
          <span className="text-xs">
            {when(made.start)} ·{" "}
            <a href={made.joinUrl} target="_blank" rel="noreferrer" className="font-medium text-primary underline">
              Join link (as a candidate)
            </a>
          </span>
          <Button size="sm" variant="ghost" onClick={remove} disabled={busy} className="ml-auto">
            {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete test meeting
          </Button>
        </div>
      )}
    </div>
  );
}

function Card({ item, onChanged }: { item: ZoomStatus; onChanged: () => void }) {
  const [open, setOpen] = useState(!item.connected);
  const [f, setF] = useState({ accountId: "", clientId: "", clientSecret: "", hostEmail: item.hostEmail ?? "" });
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    const r = await attachZoom({ interviewerId: item.id, ...f });
    setBusy(false);
    if (!r.ok) return toast.error("Zoom not attached", { description: r.error });
    toast.success(`Zoom attached for ${r.name}`, { description: `Meetings will be made in ${r.zoomName}'s Zoom. A test meeting was made and deleted.` });
    setF({ accountId: "", clientId: "", clientSecret: "", hostEmail: f.hostEmail });
    setOpen(false);
    onChanged();
  }
  async function remove() {
    if (!window.confirm(`Remove ${item.name}'s Zoom? New 1:1s won't be booked with ${item.name} until it's attached again. Sessions already booked keep their links.`)) return;
    setBusy(true);
    const r = await removeZoom({ interviewerId: item.id });
    setBusy(false);
    if (!r.ok) return toast.error("Not removed", { description: r.error });
    toast.success(`${item.name}'s Zoom removed`);
    onChanged();
  }

  return (
    <li className="glass rounded-3xl p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{item.name}</span>
        {item.connected ? (
          item.lastError ? (
            <Badge color="#dc2626">Zoom problem</Badge>
          ) : (
            <Badge color="#059669">
              <CheckCircle2 className="mr-1 size-3" /> Zoom connected
            </Badge>
          )
        ) : (
          <Badge color="#94a3b8">No Zoom yet</Badge>
        )}
        {item.hostEmail && <span className="text-xs text-muted-foreground">{item.hostEmail}</span>}
        {item.canEdit && (
          <span className="ml-auto flex gap-1.5">
            <Button size="sm" variant="outline" onClick={() => setOpen((o) => !o)} disabled={busy}>
              <Plug /> {item.connected ? "Replace" : "Attach Zoom"}
            </Button>
            {item.connected && (
              <Button size="sm" variant="ghost" onClick={remove} disabled={busy} title="Remove">
                <Trash2 />
              </Button>
            )}
          </span>
        )}
      </div>
      {item.connected && (
        <p className="mt-1 text-xs text-muted-foreground">
          Attached {when(item.connectedAt)}
          {item.lastOkAt ? ` · last worked ${when(item.lastOkAt)}` : ""}
          {item.lastError ? ` · last error: ${item.lastError}` : ""}
        </p>
      )}
      {item.connected && item.canEdit && !open && <TestMeeting item={item} />}
      {open && item.canEdit && (
        <form
          className="mt-4 grid gap-3 sm:grid-cols-2"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="grid gap-1 text-xs font-medium">
            Account ID
            <Input value={f.accountId} onChange={(e) => setF({ ...f, accountId: e.target.value })} autoComplete="off" spellCheck={false} className="font-mono text-xs" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Client ID
            <Input value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })} autoComplete="off" spellCheck={false} className="font-mono text-xs" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Client Secret
            <Input type="password" value={f.clientSecret} onChange={(e) => setF({ ...f, clientSecret: e.target.value })} autoComplete="new-password" spellCheck={false} className="font-mono text-xs" />
          </label>
          <label className="grid gap-1 text-xs font-medium">
            Email you log in to Zoom with
            <Input type="email" value={f.hostEmail} onChange={(e) => setF({ ...f, hostEmail: e.target.value })} autoComplete="off" />
          </label>
          <div className="flex items-center gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy || !f.accountId || !f.clientId || !f.clientSecret || !f.hostEmail}>
              {busy ? <Loader2 className="animate-spin" /> : <Plug />} Test &amp; attach
            </Button>
            <span className="text-xs text-muted-foreground">Checks the details with Zoom and makes a test meeting (deleted at once).</span>
          </div>
        </form>
      )}
    </li>
  );
}

/** Settings → Zoom, and the "My Zoom" page for interviewer logins. */
export function ZoomSetup() {
  const [data, setData] = useState<{ items: ZoomStatus[]; isAdmin: boolean; setupMissing: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guide, setGuide] = useState(false);

  const load = useCallback(() => {
    zoomStatus().then((r) => {
      if (!r.ok) return setError(r.error);
      setData(r);
      setGuide((g) => g || r.items.some((i) => i.canEdit && !i.connected));
    });
  }, []);
  useEffect(load, [load]);

  if (error) return <p className="text-sm text-red-700">{error}</p>;
  if (!data) return <Loader2 className="size-5 animate-spin text-muted-foreground" />;
  return (
    <div className="grid max-w-4xl gap-4">
      {data.setupMissing && (
        <p className="rounded-2xl bg-amber-50 p-3 text-sm text-amber-900">
          One step left for admins: run <code>supabase/migrations/0025_zoom.sql</code> in Supabase, then reload.
        </p>
      )}
      <Guide open={guide} onToggle={() => setGuide((g) => !g)} />
      {!data.items.length ? (
        <p className="text-sm text-muted-foreground">Your login isn&apos;t linked to an interviewer yet. Ask an admin to link it (Settings → Team users).</p>
      ) : (
        <ul className="grid gap-3">
          {data.items.map((i) => (
            <Card key={i.id} item={i} onChanged={load} />
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">
        Once your test meeting works, an admin switches Settings → 1:1 → &quot;New 1:1s are made with&quot; to Zoom. New 1:1s then go only to interviewers whose Zoom is
        connected and who are switched on (1:1 Aligned tab). Free Zoom is fine for 10-minute 1:1s; people who join early wait until you start the meeting.
      </p>
    </div>
  );
}
