"use client";

import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { getReportSettings, saveReportSettings, sendTestReport } from "@/app/(app)/sessions/pulse-actions";
import { Button } from "@/components/ui/button";
import type { ReportSettings } from "@/lib/oneone/reports";

const when = (iso: string) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));

/** Admins: the monthly target and the daily / weekly WhatsApp reports (numbers, on/off, test). */
export function ReportSettingsCard() {
  const [s, setS] = useState<ReportSettings | null>(null);
  const [numbers, setNumbers] = useState("");
  const [last, setLast] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testing, setTesting] = useState<"daily" | "weekly" | null>(null);

  useEffect(() => {
    getReportSettings().then((r) => {
      if (!r.ok) return;
      setS(r.settings);
      setNumbers(r.settings.numbers.join("\n"));
      if (r.last.lastAt && r.last.last?.length)
        setLast(`${when(r.last.lastAt)}: ${r.last.last.map((x) => `${x.kind} ${x.sent} sent${x.failed ? `, ${x.failed} failed (${x.errors[0]})` : ""}`).join(" · ")}`);
    });
  }, []);
  if (!s) return null;

  async function save() {
    setSaving(true);
    const r = await saveReportSettings({ ...s!, numbers: numbers.split(/[\s,;]+/).filter(Boolean) });
    setSaving(false);
    if (!r.ok) return toast.error("Not saved", { description: r.error });
    setS(r.settings);
    setNumbers(r.settings.numbers.join("\n"));
    toast.success("Saved");
  }
  async function test(kind: "daily" | "weekly") {
    setTesting(kind);
    const r = await sendTestReport({ kind, to: testTo || null });
    setTesting(null);
    if (!r.ok) return toast.error("Not sent", { description: r.error });
    const x = r.result;
    if (x.sent && !x.failed) toast.success(`${x.sent} message${x.sent === 1 ? "" : "s"} sent`, { description: `${kind === "daily" ? "Daily" : "Weekly"} report · ${x.period}` });
    else toast.error(`${x.sent} sent, ${x.failed} failed`, { description: x.errors[0] });
  }

  return (
    <section className="glass grid gap-4 rounded-3xl p-4 sm:p-6">
      <div>
        <h2 className="text-base font-semibold">Target &amp; WhatsApp reports</h2>
        <p className="text-xs text-muted-foreground">
          Every day at 9 PM (today&apos;s numbers) and every Sunday at 9 PM (Mon–Sun) a WhatsApp goes to the numbers below: one message per interviewer with sessions, plus
          the team total. Aligned, taken (Selected + Rejected), selected, rejected, no-show, LOI sent, show-up %, taken → LOI %, and the month so far against the target.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
        <label className="grid gap-1 text-xs font-medium">
          Admin WhatsApp numbers (one per line, up to 10)
          <textarea
            rows={3}
            value={numbers}
            onChange={(e) => setNumbers(e.target.value)}
            placeholder="98XXXXXXXX"
            className="rounded-lg border border-black/10 bg-white/80 p-2 font-mono text-sm font-normal"
          />
        </label>
        <div className="grid content-start gap-3">
          <label className="grid gap-1 text-xs font-medium">
            Monthly target per interviewer (1:1s taken)
            <input type="number" min={1} value={s.target} onChange={(e) => setS({ ...s, target: Number(e.target.value) })} className="h-9 w-32 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal" />
          </label>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.daily} onChange={(e) => setS({ ...s, daily: e.target.checked })} /> Daily at 9 PM
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.weekly} onChange={(e) => setS({ ...s, weekly: e.target.checked })} /> Weekly, Sunday 9 PM
            </label>
          </div>
          <label className="grid gap-1 text-xs font-medium">
            AI Sensy API campaign
            <input value={s.campaign} onChange={(e) => setS({ ...s, campaign: e.target.value })} className="h-9 w-64 rounded-lg border border-black/10 bg-white/80 px-2 text-sm font-normal" />
          </label>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={save} disabled={saving}>
          {saving && <Loader2 className="animate-spin" />} Save
        </Button>
        <span className="ml-auto text-xs text-muted-foreground">Send a test now to</span>
        <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="all saved numbers" className="h-9 w-40 rounded-lg border border-black/10 bg-white/80 px-2 text-sm" />
        <Button size="sm" variant="outline" onClick={() => test("daily")} disabled={!!testing}>
          {testing === "daily" ? <Loader2 className="animate-spin" /> : <Send />} Today&apos;s report
        </Button>
        <Button size="sm" variant="outline" onClick={() => test("weekly")} disabled={!!testing}>
          {testing === "weekly" ? <Loader2 className="animate-spin" /> : <Send />} This week&apos;s
        </Button>
      </div>
      {last && <p className="text-xs text-muted-foreground">Last automatic send: {last}</p>}
    </section>
  );
}
