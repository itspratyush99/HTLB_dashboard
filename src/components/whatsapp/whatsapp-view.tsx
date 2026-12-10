"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, RefreshCw, Search } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/dates";
import { ROLE_COLORS } from "@/lib/brand";
import type { Interviewer, Stage } from "@/lib/candidates/types";
import type { WhatsAppStatus } from "@/lib/whatsapp/webhook";
import type { Viewer } from "@/lib/viewer";
import { CandidateDrawer } from "@/components/candidates/candidate-drawer";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { WA_STATUS, WhatsAppStatusBadge } from "./status";

type Row = {
  id: string;
  candidate_id: string | null;
  candidate_name: string;
  role: "ZBM" | "HOS" | null;
  destination: string;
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
  sender: { full_name: string } | null;
};

const FILTERS: ("all" | WhatsAppStatus)[] = ["all", "replied", "read", "delivered", "sent", "failed"];
const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];
const LIMIT = 500;

/** Every WhatsApp message sent from the tracker, newest first, with its status and replies. */
export function WhatsAppView({ stages, interviewers, viewer }: { stages: Stage[]; interviewers: Interviewer[]; viewer: Viewer }) {
  const supabase = useMemo(() => createClient(), []);
  const [days, setDays] = useState(7);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("all");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [drawerId, setDrawerId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const since = days === 1 ? new Date(new Date().setHours(0, 0, 0, 0)) : new Date(Date.now() - days * 86400000);
    const { data, error } = await supabase
      .from("whatsapp_messages")
      .select("id, candidate_id, candidate_name, role, destination, campaign, campaign_label, status, error, reply_text, replies, created_at, delivered_at, read_at, last_reply_at, sender:profiles(full_name)")
      .gte("created_at", since.toISOString())
      .order("created_at", { ascending: false })
      .limit(LIMIT);
    setLoading(false);
    if (error) return setError(error.message);
    setError(null);
    setRows((data ?? []) as unknown as Row[]);
  }, [supabase, days]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: rows?.length ?? 0 };
    for (const r of rows ?? []) c[r.status] = (c[r.status] ?? 0) + 1;
    return c;
  }, [rows]);
  // "Read" also counts replied (they read it), "Delivered" counts read + replied: the funnel view.
  const reached = (s: WhatsAppStatus) => (rows ?? []).filter((r) => (WA_RANK[r.status] ?? 0) >= WA_RANK[s]).length;

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const digits = needle.replace(/\D/g, "");
    return (rows ?? []).filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (!needle ||
          r.candidate_name.toLowerCase().includes(needle) ||
          (digits.length >= 4 && r.destination.includes(digits)) ||
          (r.campaign_label ?? r.campaign).toLowerCase().includes(needle) ||
          (r.reply_text ?? "").toLowerCase().includes(needle)),
    );
  }, [rows, filter, q]);

  const total = rows?.length ?? 0;
  // Delivered / read / replies only arrive through an AI Sensy webhook (PRO plan). Until the first one
  // arrives, show only what the tracker knows itself: accepted (Sent) or rejected (Failed).
  const tracked = (rows ?? []).some((r) => r.status === "delivered" || r.status === "read" || r.status === "replied" || r.delivered_at);
  const filters = tracked ? FILTERS : FILTERS.filter((f) => f === "all" || f === "sent" || f === "failed");
  const pct = (n: number) => (total ? `${Math.round((n / total) * 100)}%` : "–");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {RANGES.map((r) => (
          <Button key={r.days} size="sm" variant={days === r.days ? "default" : "outline"} onClick={() => setDays(r.days)}>
            {r.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onClick={load} disabled={loading}>
          {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />} Refresh
        </Button>
      </div>

      {rows && (
        <div className={cn("grid grid-cols-2 gap-3", tracked ? "sm:grid-cols-5" : "sm:grid-cols-3")}>
          <Stat label="Messages" value={total} />
          {tracked ? (
            <>
              <Stat label="Delivered" value={reached("delivered")} sub={pct(reached("delivered"))} />
              <Stat label="Read" value={reached("read")} sub={pct(reached("read"))} />
              <Stat label="Replied" value={counts.replied ?? 0} sub={pct(counts.replied ?? 0)} tone="good" />
            </>
          ) : (
            <Stat label="Sent (accepted by AI Sensy)" value={total - (counts.failed ?? 0)} sub={pct(total - (counts.failed ?? 0))} tone="good" />
          )}
          <Stat label="Failed" value={counts.failed ?? 0} sub={pct(counts.failed ?? 0)} tone={counts.failed ? "bad" : undefined} />
        </div>
      )}

      {rows && !tracked && total > 0 && (
        <p className="text-xs text-muted-foreground">
          Delivered, read and replies aren&apos;t tracked here: that needs an AI Sensy webhook (PRO plan). Replies are in AI Sensy&apos;s inbox.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {filters.map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium",
                filter === f ? "border-primary bg-primary text-primary-foreground" : "border-black/10 bg-white/60 hover:bg-white",
              )}
            >
              {f === "all" ? "All" : WA_STATUS[f].label} <span className="opacity-70">{counts[f] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input className="pl-8" placeholder={tracked ? "Name, mobile, campaign or reply" : "Name, mobile or campaign"} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {error && <p className="text-sm text-red-700">Couldn&apos;t load messages: {error}</p>}
      {!rows && !error && (
        <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Loading…
        </div>
      )}
      {rows && shown.length === 0 && (
        <p className="glass rounded-2xl p-6 text-center text-sm text-muted-foreground">
          {total === 0 ? "No WhatsApp messages sent from the tracker in this period. Select candidates in ZBM, HOS or All and use Send on WhatsApp." : "Nothing matches."}
        </p>
      )}
      {rows && total >= LIMIT && <p className="text-xs text-muted-foreground">Showing the latest {LIMIT}. Pick a shorter period to see all.</p>}

      {shown.length > 0 && (
        <div className="glass overflow-x-auto rounded-2xl">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr className="border-b border-black/5">
                <th className="px-3 py-2 font-medium">Candidate</th>
                <th className="px-3 py-2 font-medium">Campaign</th>
                <th className="px-3 py-2 font-medium">Status</th>
                {tracked && <th className="px-3 py-2 font-medium">Reply</th>}
                <th className="px-3 py-2 font-medium">Sent</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="border-b border-black/5 align-top last:border-0">
                  <td className="px-3 py-2">
                    {r.candidate_id ? (
                      <button className="font-medium text-primary hover:underline" onClick={() => setDrawerId(r.candidate_id)}>
                        {r.candidate_name}
                      </button>
                    ) : (
                      <span className="font-medium">{r.candidate_name}</span>
                    )}
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {r.role && <Badge color={ROLE_COLORS[r.role]}>{r.role}</Badge>}+{r.destination.slice(0, 2)} {r.destination.slice(2)}
                    </div>
                  </td>
                  <td className="px-3 py-2">{r.campaign_label ?? r.campaign}</td>
                  <td className="px-3 py-2">
                    <WhatsAppStatusBadge status={r.status} />
                    {r.status === "failed" && r.error && <div className="max-w-56 text-xs text-red-700">{r.error}</div>}
                    {r.status !== "failed" && (r.read_at || r.delivered_at) && (
                      <div className="text-xs text-muted-foreground">{formatDateTime(r.read_at ?? r.delivered_at!)}</div>
                    )}
                  </td>
                  {tracked && <td className="max-w-80 px-3 py-2">
                    {r.reply_text ? (
                      <>
                        <p className="line-clamp-3 rounded-lg bg-emerald-50 px-2 py-1 text-xs whitespace-pre-wrap text-emerald-950">{r.reply_text}</p>
                        <span className="text-xs text-muted-foreground">
                          {r.last_reply_at && formatDateTime(r.last_reply_at)}
                          {r.replies > 1 && ` · ${r.replies} replies`}
                        </span>
                      </>
                    ) : (
                      <span className="text-xs text-muted-foreground">–</span>
                    )}
                  </td>}
                  <td className="px-3 py-2 text-xs whitespace-nowrap text-muted-foreground">
                    {formatDateTime(r.created_at)}
                    {r.sender && <div>by {r.sender.full_name}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <CandidateDrawer candidateId={drawerId} onClose={() => setDrawerId(null)} stages={stages} interviewers={interviewers} viewer={viewer} onChanged={load} />
    </div>
  );
}

const WA_RANK: Record<WhatsAppStatus, number> = { failed: 0, sent: 1, delivered: 2, read: 3, replied: 4 };

function Stat({ label, value, sub, tone }: { label: string; value: number; sub?: string; tone?: "good" | "bad" }) {
  return (
    <div className="glass rounded-2xl p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-2xl font-semibold tabular-nums", tone === "good" && "text-emerald-700", tone === "bad" && "text-red-700")}>{value.toLocaleString("en-IN")}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub} of messages</div>}
    </div>
  );
}
