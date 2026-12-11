"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Plus, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { CAMPAIGNS_KEY, campaignConflict, mediaUrlProblem, PARAM_TOKENS, type CampaignRole, type WhatsAppCampaign } from "@/lib/whatsapp/campaigns";
import { sendWhatsAppTest } from "@/app/(app)/whatsapp/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface WhatsAppSettingsData {
  campaigns: WhatsAppCampaign[];
  keySet: boolean;
  secretSet: boolean;
  serviceKeySet: boolean;
  webhookUrl: string;
}

const TOPICS = ["contact.campaign.sent", "contact.campaign.delivered", "contact.campaign.read", "message.status.updated", "message.sender.user"];
const selectCls = "h-9 rounded-lg border border-black/10 bg-white/80 px-2 pr-8 text-sm";

function Panel({ title, description, children }: { title: string; description: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="glass max-w-4xl rounded-3xl p-4 sm:p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function WhatsAppSettings({ data, tagNames, isAdmin }: { data: WhatsAppSettingsData; tagNames: string[]; isAdmin: boolean }) {
  return (
    <div className="grid gap-4">
      <Connection data={data} />
      <Campaigns data={data} tagNames={tagNames} />
      {isAdmin && <RecentEvents />}
    </div>
  );
}

// ------------------------------------------------------------------ connection status

function Connection({ data }: { data: WhatsAppSettingsData }) {
  const [copied, setCopied] = useState(false);
  const row = (ok: boolean, name: string, what: string, optional = false) => (
    <li className="flex items-start gap-2">
      {ok ? <Check className="mt-0.5 size-4 shrink-0 text-emerald-600" /> : optional ? <span className="mt-0.5 size-4 shrink-0 text-center text-muted-foreground">–</span> : <X className="mt-0.5 size-4 shrink-0 text-red-600" />}
      <span>
        <code className="text-xs font-semibold">{name}</code> <span className="text-muted-foreground">: {what}</span>
        {!ok && !optional && <b className="text-red-700"> Missing</b>}
      </span>
    </li>
  );
  return (
    <Panel
      title="AI Sensy connection"
      description="The keys live only in Vercel (Project → Settings → Environment Variables), never in the tracker or in chat. After adding or changing one, redeploy so it takes effect."
    >
      <ul className="grid gap-2 text-sm">
        {row(data.keySet, "AISENSY_API_KEY", "AI Sensy → Developer Hub → API Campaign Key. Needed to send.")}
        {row(data.secretSet, "AISENSY_WEBHOOK_SECRET", "optional, only for the webhook below.", true)}
      </ul>
      <details className="mt-5 text-sm">
        <summary className="cursor-pointer font-medium">Optional: delivered / read / replies (needs AI Sensy PRO plan)</summary>
      <div className="mt-2 space-y-2">
        <p className="text-muted-foreground">
          AI Sensy only offers webhooks on its PRO plan or above. Without it, sending works fully; the tracker just can&apos;t see delivery, reads or replies (those stay in AI Sensy&apos;s inbox).
          If you ever upgrade: set <code className="text-xs">AISENSY_WEBHOOK_SECRET</code> in Vercel, then in AI Sensy → Developer Hub → Project Webhooks → Add Webhook:
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded bg-muted px-2 py-1 text-xs">{data.webhookUrl}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              navigator.clipboard.writeText(data.webhookUrl).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
        <p className="text-muted-foreground">
          Tick these topics:{" "}
          {TOPICS.map((t, i) => (
            <span key={t}>
              {i > 0 && ", "}
              <code className="text-xs">{t}</code>
            </span>
          ))}
          . Use the same shared secret as <code className="text-xs">AISENSY_WEBHOOK_SECRET</code>.
        </p>
      </div>
      </details>
    </Panel>
  );
}

// ------------------------------------------------------------------ campaigns

function paramKind(p: string) {
  return PARAM_TOKENS.some((t) => t.token === p) ? p : "fixed";
}

function Campaigns({ data, tagNames }: { data: WhatsAppSettingsData; tagNames: string[] }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [pending, start] = useTransition();
  const [list, setList] = useState<WhatsAppCampaign[]>(data.campaigns);
  const [saving, setSaving] = useState(false);
  const [testMobile, setTestMobile] = useState("");
  const [testing, setTesting] = useState<string | null>(null);
  const saved = JSON.stringify(data.campaigns);
  const dirty = JSON.stringify(list) !== saved;

  const update = (i: number, patch: Partial<WhatsAppCampaign>) => setList((l) => l.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const tagOptions = ["No tag", ...tagNames];

  async function save() {
    const clean = list.map((c) => ({ ...c, label: c.label.trim() || c.campaign.trim() || "Campaign", campaign: c.campaign.trim(), params: c.params.map((p) => p.trim()), mediaUrl: c.mediaUrl.trim() }));
    const badImage = clean.find((c) => mediaUrlProblem(c.mediaUrl));
    if (badImage) return toast.error(`${badImage.label}: the image link ${mediaUrlProblem(badImage.mediaUrl)}.`);
    const conflict = campaignConflict(clean);
    if (conflict) return toast.error(conflict);
    if (clean.some((c) => c.params.some((p) => !p))) return toast.error("A template value is empty. Type the fixed text or remove that value.");
    setSaving(true);
    const { error } = await supabase.from("app_settings").upsert({ key: CAMPAIGNS_KEY, value: clean });
    setSaving(false);
    if (error) return toast.error(error.message);
    setList(clean);
    toast.success("WhatsApp campaigns saved");
    start(() => router.refresh());
  }

  async function test(c: WhatsAppCampaign) {
    if (dirty) return toast.error("Save the campaigns first.");
    setTesting(c.id);
    const r = await sendWhatsAppTest({ campaignId: c.id, mobile: testMobile });
    setTesting(null);
    if (r.ok) toast.success(`Test sent to ${r.to}`, { description: "Check WhatsApp on that phone." });
    else toast.error("Test not sent", { description: r.error });
  }

  return (
    <Panel
      title="Campaigns"
      description={
        <>
          In AI Sensy, make one <b>API campaign</b> per message (Campaigns → + Launch → API Campaign → pick the approved template → Set live), then type its exact
          name here. &quot;Picked for people tagged&quot; is the group whose selection picks this campaign automatically (e.g. the 48h message for people tagged 72h).
          After any send, everyone AI Sensy accepts moves one tag on from their own tag (No tag → 72h → 48h → 24h → Hold); the send window lets you untick that.
          Fill each <code>{"{{1}}"}</code>, <code>{"{{2}}"}</code>… of the template in order. Different templates for ZBM and HOS? Click{" "}
          <b>Separate ZBM and HOS campaigns</b> below: each step gets a ZBM card and a HOS card, and each candidate gets their role&apos;s message.
        </>
      }
    >
      <label className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Test number</span>
        <Input className="h-9 w-40" inputMode="numeric" placeholder="your mobile" value={testMobile} onChange={(e) => setTestMobile(e.target.value)} />
        <span className="text-xs text-muted-foreground">Used by the Send test buttons only; not saved.</span>
      </label>
      <div className="grid gap-3">
        {list.map((c, i) => (
          <div key={c.id} className="grid gap-3 rounded-2xl border border-black/10 bg-white/50 p-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_1.3fr_auto_auto_auto]">
              <label className="grid gap-1 text-xs font-medium">
                Name in the tracker
                <Input value={c.label} onChange={(e) => update(i, { label: e.target.value })} placeholder="72h reminder" />
              </label>
              <label className="grid gap-1 text-xs font-medium">
                AI Sensy API campaign name
                <Input value={c.campaign} onChange={(e) => update(i, { campaign: e.target.value })} placeholder="exactly as in AI Sensy" className="font-mono text-xs" />
              </label>
              <label className="grid gap-1 text-xs font-medium">
                Picked for people tagged
                <select className={selectCls} value={c.forTag ?? ""} onChange={(e) => update(i, { forTag: e.target.value || null })}>
                  <option value="">Choose by hand</option>
                  {tagOptions.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-xs font-medium">
                For
                <select className={selectCls} value={c.role ?? ""} onChange={(e) => update(i, { role: (e.target.value || null) as CampaignRole | null })}>
                  <option value="">ZBM + HOS</option>
                  <option value="ZBM">ZBM only</option>
                  <option value="HOS">HOS only</option>
                </select>
              </label>
              <button type="button" title="Remove campaign" className="self-end rounded-lg p-2 text-muted-foreground hover:bg-red-50 hover:text-red-700" onClick={() => setList((l) => l.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <div className="grid gap-1.5">
              <label className="grid gap-1 text-xs font-medium">
                <span>
                  Header image link <span className="font-normal text-muted-foreground">(only if this template has an image at the top)</span>
                </span>
                <div className="flex items-center gap-2">
                  <Input
                    value={c.mediaUrl}
                    onChange={(e) => update(i, { mediaUrl: e.target.value })}
                    placeholder="https://… .jpg or .png (public link to the image itself)"
                    className="text-xs"
                  />
                  {c.mediaUrl && !mediaUrlProblem(c.mediaUrl.trim()) && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={c.mediaUrl.trim()} alt="" className="h-9 w-14 shrink-0 rounded border border-black/10 object-cover" />
                  )}
                </div>
                {c.mediaUrl && mediaUrlProblem(c.mediaUrl.trim()) && <span className="font-normal text-red-700">This link {mediaUrlProblem(c.mediaUrl.trim())}.</span>}
              </label>
            </div>
            <div className="grid gap-1.5">
              <span className="text-xs font-medium">Template values</span>
              {c.params.length === 0 && <span className="text-xs text-muted-foreground">None: the template has no {"{{1}}"}.</span>}
              {c.params.map((p, k) => {
                const kind = paramKind(p);
                return (
                  <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
                    <code className="w-12 text-xs">{`{{${k + 1}}}`}</code>
                    <select
                      className={selectCls}
                      value={kind}
                      onChange={(e) => update(i, { params: c.params.map((x, m) => (m === k ? (e.target.value === "fixed" ? "" : e.target.value) : x)) })}
                    >
                      {PARAM_TOKENS.map((t) => (
                        <option key={t.token} value={t.token}>{t.label}</option>
                      ))}
                      <option value="fixed">Fixed text…</option>
                    </select>
                    {kind === "fixed" && (
                      <Input
                        className="h-9 max-w-72"
                        placeholder="e.g. the test link"
                        value={p}
                        onChange={(e) => update(i, { params: c.params.map((x, m) => (m === k ? e.target.value : x)) })}
                      />
                    )}
                    <button type="button" className="text-xs text-muted-foreground hover:text-red-700" onClick={() => update(i, { params: c.params.filter((_, m) => m !== k) })}>
                      Remove
                    </button>
                  </div>
                );
              })}
              <button type="button" className="justify-self-start text-xs text-primary hover:underline" onClick={() => update(i, { params: [...c.params, "{first_name}"] })}>
                + Add {`{{${c.params.length + 1}}}`}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-black/5 pt-2 text-xs text-muted-foreground">
              <Button size="sm" variant="outline" disabled={!c.campaign || !data.keySet || testing !== null || !testMobile.trim()} onClick={() => test(c)}>
                {testing === c.id ? <Loader2 className="animate-spin" /> : <Send />} Send test
              </Button>
              <span>{!data.keySet ? "Needs AISENSY_API_KEY." : !testMobile.trim() ? "Type your test number above." : `To +91 ${testMobile.replace(/\D/g, "").slice(-10)}, with your name as the candidate.`}</span>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => setList((l) => [...l, { id: `c${Date.now().toString(36)}`, label: "", campaign: "", forTag: null, role: null, params: ["{first_name}"], mediaUrl: "" }])}
          >
            <Plus /> Add campaign
          </Button>
          {list.some((c) => !c.role) && (
            <Button
              variant="outline"
              title="Turns every ZBM + HOS campaign into two: one for ZBM and one for HOS, to fill with each role's own AI Sensy campaign"
              onClick={() =>
                setList((l) =>
                  l.flatMap((c) =>
                    c.role
                      ? [c]
                      : (["ZBM", "HOS"] as const).map((role) => ({
                          ...c,
                          id: `${c.id}-${role.toLowerCase()}`,
                          role,
                          label: `${role} ${c.label}`.trim(),
                          campaign: role === "ZBM" ? c.campaign : "",
                        })),
                  ),
                )
              }
            >
              Separate ZBM and HOS campaigns
            </Button>
          )}
          <Button onClick={save} disabled={!dirty || saving || pending}>
            {(saving || pending) && <Loader2 className="animate-spin" />} Save campaigns
          </Button>
          {dirty && <span className="self-center text-xs text-amber-700">Unsaved changes</span>}
        </div>
      </div>
    </Panel>
  );
}

// ------------------------------------------------------------------ recent webhook notifications (admins)

type EventRow = { id: number; received_at: string; topic: string | null; phone10: string | null; outcome: string | null; payload: unknown };

function RecentEvents() {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<EventRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    supabase
      .from("whatsapp_events")
      .select("id, received_at, topic, phone10, outcome, payload")
      .order("received_at", { ascending: false })
      .limit(20)
      .then(({ data, error }) => {
        if (error) setError(error.message);
        else setRows((data ?? []) as EventRow[]);
      });
  }, [supabase, tick]);
  // Nothing to show until a webhook (AI Sensy PRO plan) has sent something.
  if (!error && (!rows || rows.length === 0)) return null;
  return (
    <Panel title="Latest notifications from AI Sensy" description="The last 20 webhook calls, exactly as received (admins only). Use this to check the webhook is working. Kept for 60 days.">
      <Button size="sm" variant="outline" className="mb-3" onClick={() => setTick((t) => t + 1)}>Refresh</Button>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {rows && rows.length === 0 && <p className="text-sm text-muted-foreground">Nothing received yet.</p>}
      <ul className="grid gap-1.5 text-sm">
        {rows?.map((r) => (
          <li key={r.id}>
            <details className="rounded-lg border border-black/10 bg-white/50 px-3 py-1.5">
              <summary className="cursor-pointer">
                <span className="text-xs text-muted-foreground">{new Date(r.received_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</span>{" "}
                <code className="text-xs">{r.topic || "?"}</code> {r.phone10 && <span className="text-xs">· {r.phone10}</span>}{" "}
                <span className={cn("text-xs font-medium", /no matching|ignored|duplicate/.test(r.outcome ?? "") ? "text-muted-foreground" : "text-emerald-700")}>→ {r.outcome}</span>
              </summary>
              <pre className="mt-2 max-h-64 overflow-auto rounded bg-muted p-2 text-[11px]">{JSON.stringify(r.payload, null, 2)}</pre>
            </details>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
