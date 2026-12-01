"use client";

import { useMemo, useState } from "react";
import { Download, FileSpreadsheet, Loader2, RotateCcw, Search, XCircle } from "lucide-react";
import { toast } from "sonner";
import { formatInTimeZone } from "date-fns-tz";
import { createClient } from "@/lib/supabase/client";
import { IST } from "@/lib/dates";
import { ROLE_COLORS } from "@/lib/brand";
import { readSheet } from "@/lib/naukri/read";
import type { Role } from "@/lib/naukri/types";
import { parseInterviewFile, type ListFile } from "@/lib/interview-list/parse";
import { buildIndex, parsePastedLines, searchRow, type Hit, type IndexedCandidate, type RowResult } from "@/lib/global-search/match";
import { loadSearchIndex } from "@/lib/global-search/load";
import { buildBulkSenderCsv, fileNamePart, type ExportCandidate, type TagMode } from "@/lib/export/bulk-sender";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dropzone } from "@/components/upload/dropzone";

type Filter = "all" | "found" | "possible" | "not found";
type Done = { source: string; results: RowResult[]; total: number };
const FILTER_LABEL: Record<Filter, string> = { all: "In the list", found: "Found", possible: "Possible match", "not found": "Not in tracker" };

/**
 * Global search: drop a CSV / Excel (or paste lines), find everyone in the tracker by mobile, email and
 * name, see possible matches (similar names, spellings, surnames…), tick who to include and download the
 * AI Sensy / Bulk Sender CSV.
 */
export function GlobalSearch() {
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [pasted, setPasted] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set()); // `${rowNumber}|${candidateId}` or `${rowNumber}|file`
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [tagMode, setTagMode] = useState<TagMode>("none");
  const [customTag, setCustomTag] = useState("");
  const [index, setIndex] = useState<IndexedCandidate[] | null>(null);

  async function run(source: string, file: ListFile) {
    setError(null);
    if (file.missingColumns.length) return setError("No name, mobile or email column found in this list.");
    if (!file.rows.length) return setError("No rows with a name, mobile or email.");
    try {
      setBusy("Loading the tracker…");
      const all = index ?? (await loadSearchIndex(supabase));
      setIndex(all);
      setBusy(`Searching ${file.rows.length} people in ${all.length.toLocaleString("en-IN")} candidates…`);
      await new Promise((r) => setTimeout(r, 20)); // let the message paint
      const idx = buildIndex(all);
      const results = file.rows.map((row) => searchRow(row, idx, { role }));
      setDone({ source, results, total: all.length });
      // Tick everyone found for sure; possible matches are left for you to decide.
      setPicked(new Set(results.flatMap((r) => r.hits.filter((h) => h.sure).map((h) => `${r.row.rowNumber}|${h.candidate.id}`))));
      setFilter("all");
      setQuery("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  }

  async function onFile(f: File) {
    try {
      await run(f.name, parseInterviewFile(readSheet(await f.arrayBuffer(), f.name)));
    } catch (e) {
      setError(`Couldn't read ${f.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  function onPaste() {
    if (pasted.trim()) void run("Pasted list", parseInterviewFile(parsePastedLines(pasted)));
  }

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: 0, found: 0, possible: 0, "not found": 0 };
    for (const r of done?.results ?? []) {
      c.all++;
      c[r.status]++;
    }
    return c;
  }, [done]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (done?.results ?? []).filter(
      (r) =>
        (filter === "all" || r.status === filter) &&
        (!q || [r.row.name, r.row.phone, r.row.email, ...r.hits.map((h) => h.candidate.name)].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [done, filter, query]);

  // What goes into the CSV: ticked tracker people + ticked "not in tracker" rows (name + mobile from the list).
  const exportRows: ExportCandidate[] = useMemo(() => {
    if (!done) return [];
    const out: ExportCandidate[] = [];
    for (const r of done.results) {
      for (const h of r.hits) if (picked.has(`${r.row.rowNumber}|${h.candidate.id}`)) out.push(h.candidate);
      if (picked.has(`${r.row.rowNumber}|file`))
        out.push({ id: `file-${r.row.rowNumber}`, name: r.row.name ?? "", primary_phone: r.row.phone, stage_name: null, interviewer_name: null });
    }
    return out;
  }, [done, picked]);
  const preview = useMemo(() => buildBulkSenderCsv(exportRows, { mode: tagMode, customText: customTag }), [exportRows, tagMode, customTag]);
  const fileName = done
    ? `Search_${fileNamePart(done.source.replace(/\.(csv|xlsx?)$/i, "")).slice(0, 40)}_${formatInTimeZone(new Date(), IST, "dd-MMM-yyyy")}.csv`
    : "";

  function toggle(key: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  }
  function tickAll(kind: "found" | "possible" | "file") {
    if (!done) return;
    setPicked((s) => {
      const n = new Set(s);
      for (const r of done.results) {
        if (kind === "file") {
          if (r.status === "not found" && r.row.phone && r.row.name) n.add(`${r.row.rowNumber}|file`);
        } else for (const h of r.hits) if (h.sure === (kind === "found")) n.add(`${r.row.rowNumber}|${h.candidate.id}`);
      }
      return n;
    });
  }

  async function download() {
    if (!done || !preview.includedIds.length) return;
    if (tagMode === "custom" && !customTag.trim()) return toast.error("Type the custom tag text, or choose another Tags option.");
    const url = URL.createObjectURL(new Blob([preview.csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    const trackerIds = preview.includedIds.filter((id) => !id.startsWith("file-"));
    const { error } = await supabase.from("activity_log").insert({
      action: "export",
      role,
      details: {
        file_name: fileName,
        source: `Global search: ${done.source}`,
        exported: preview.includedIds.length,
        selected: exportRows.length,
        from_list_not_in_tracker: preview.includedIds.length - trackerIds.length,
        skipped_invalid_phone: preview.skipped.filter((s) => s.reason === "invalid phone").length,
        skipped_duplicate_mobile: preview.skipped.filter((s) => s.reason === "duplicate mobile").length,
        tags: tagMode === "custom" ? `custom: ${customTag.trim()}` : tagMode,
        candidate_ids: trackerIds,
      },
    });
    if (error) toast.warning("File downloaded, but the export couldn't be added to the Activity Log", { description: error.message });
    else toast.success(`${fileName} downloaded · ${preview.includedIds.length} people`);
  }

  // ------------------------------------------------------------------ render
  if (!done) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Look in:</span>
          {([null, "ZBM", "HOS"] as const).map((r) => (
            <button
              key={r ?? "both"}
              type="button"
              onClick={() => setRole(r)}
              className={cn("rounded-full border px-3 py-1 text-xs font-medium", role === r ? "border-primary bg-primary text-white" : "border-black/10 bg-white/70 hover:bg-white")}
            >
              {r ?? "ZBM + HOS"}
            </button>
          ))}
        </div>
        <Dropzone onFile={onFile} onReject={(m) => toast.error(m)} title="Drop a CSV or Excel list here" hint="Any file with a name, mobile or email column · up to 15 MB" />
        <div className="glass flex flex-col gap-3 rounded-2xl p-4">
          <p className="text-sm font-medium">…or paste names, mobiles or emails (one person per line)</p>
          <textarea
            value={pasted}
            onChange={(e) => setPasted(e.target.value)}
            rows={5}
            placeholder={"Ravi Kumar, 9876543210\nshubhasishd@gmail.com\nPrashant Kale"}
            className="rounded-xl border border-black/10 bg-white/80 px-3 py-2 font-mono text-sm"
          />
          <Button className="self-start" onClick={onPaste} disabled={!pasted.trim() || !!busy}>
            <Search /> Search
          </Button>
        </div>
        {busy && (
          <Card>
            <CardContent className="flex items-center gap-3 p-6 text-sm"><Loader2 className="size-5 animate-spin text-primary" /> {busy}</CardContent>
          </Card>
        )}
        {error && (
          <Card className="border-red-200 bg-red-50/80">
            <CardContent className="flex items-start gap-3 p-5 text-sm text-red-800"><XCircle className="mt-0.5 size-5 shrink-0" /> {error}</CardContent>
          </Card>
        )}
      </div>
    );
  }

  const invalid = preview.skipped.filter((s) => s.reason === "invalid phone").length;
  const dupes = preview.skipped.filter((s) => s.reason === "duplicate mobile").length;
  return (
    <div className="flex flex-col gap-5">
      <div className="glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <FileSpreadsheet className="size-5 shrink-0 text-emerald-600" />
          <p className="truncate text-sm font-medium">
            {done.source} · {done.results.length} people searched in {done.total.toLocaleString("en-IN")} candidates{role ? ` (${role} only)` : ""}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => { setDone(null); setPicked(new Set()); }}>
          <RotateCcw /> New search
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["all", "found", "possible", "not found"] as Filter[]).map((f) => (
          <button key={f} type="button" onClick={() => setFilter(f)} className={cn("glass rounded-2xl p-3 text-left", filter === f && "ring-2 ring-primary")}>
            <div className="text-xs text-muted-foreground">{FILTER_LABEL[f]}</div>
            <div className={cn("mt-1 text-xl font-semibold tabular-nums", f === "found" && "text-emerald-700", f === "possible" && "text-amber-700")}>{counts[f]}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter these results…" className="max-w-xs" />
        <span className="ml-auto text-xs text-muted-foreground">Tick:</span>
        <Button size="sm" variant="outline" onClick={() => tickAll("found")}>All found</Button>
        <Button size="sm" variant="outline" onClick={() => tickAll("possible")}>All possible</Button>
        <Button size="sm" variant="outline" onClick={() => tickAll("file")} title="People not in the tracker, using the name and mobile from your list">
          Not in tracker (from list)
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
      </div>

      <div className="glass overflow-x-auto rounded-2xl">
        <table className="w-full text-sm">
          <thead className="border-b border-black/[0.06] text-left text-xs text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">In your list</th>
              <th className="px-3 py-2 font-medium">In the tracker</th>
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 500).map((r) => (
              <tr key={r.row.rowNumber} className="border-b border-black/[0.04] align-top last:border-0">
                <td className="w-[32%] px-3 py-2.5">
                  <div className="font-medium">{r.row.name ?? "—"}</div>
                  <div className="text-xs text-muted-foreground">{[r.row.phone, r.row.email].filter(Boolean).join(" · ") || "no mobile / email"}</div>
                </td>
                <td className="px-3 py-2">
                  {r.hits.length === 0 ? (
                    <label className={cn("flex items-center gap-2 py-0.5 text-xs", r.row.phone && r.row.name ? "cursor-pointer" : "opacity-60")}>
                      <input
                        type="checkbox"
                        className="size-4 accent-[#1f4d36]"
                        disabled={!r.row.phone || !r.row.name}
                        checked={picked.has(`${r.row.rowNumber}|file`)}
                        onChange={() => toggle(`${r.row.rowNumber}|file`)}
                      />
                      <span className="text-muted-foreground">
                        Not in the tracker{r.row.phone && r.row.name ? " — tick to include with the name and mobile from your list" : " (no name or mobile to export)"}
                      </span>
                    </label>
                  ) : (
                    <div className="flex flex-col gap-1">
                      {r.hits.map((h) => (
                        <HitLine key={h.candidate.id} hit={h} checked={picked.has(`${r.row.rowNumber}|${h.candidate.id}`)} onToggle={() => toggle(`${r.row.rowNumber}|${h.candidate.id}`)} />
                      ))}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length > 500 && <p className="p-3 text-xs text-muted-foreground">Showing the first 500 of {shown.length}. Use the filter box to narrow down; ticks and the export include everyone.</p>}
        {!shown.length && <p className="p-6 text-sm text-muted-foreground">Nothing here.</p>}
      </div>

      <div className="glass sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="text-sm">
          <b>{preview.includedIds.length}</b> in the AI Sensy CSV
          {preview.skipped.length > 0 && (
            <span className="text-muted-foreground"> · skipped {invalid ? `${invalid} without a valid mobile` : ""}{invalid && dupes ? ", " : ""}{dupes ? `${dupes} with the same mobile twice` : ""}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select className="h-9 rounded-lg border border-black/10 bg-white/80 px-2 text-sm" value={tagMode} onChange={(e) => setTagMode(e.target.value as TagMode)} aria-label="Tags column">
            <option value="none">Tags: empty</option>
            <option value="stage">Tags: stage</option>
            <option value="interviewer">Tags: interviewer</option>
            <option value="custom">Tags: custom text…</option>
          </select>
          {tagMode === "custom" && <Input value={customTag} onChange={(e) => setCustomTag(e.target.value)} placeholder="Tag text" className="h-9 w-36" />}
          <Button onClick={download} disabled={!preview.includedIds.length}>
            <Download /> Download for AI Sensy
          </Button>
        </div>
      </div>
      <p className="-mt-2 text-xs text-muted-foreground">
        Same format as the Bulk Sender export (Name, Mobile Number, Source, Tags, booking_at). Don&apos;t open and save it in Excel before uploading.
      </p>
    </div>
  );
}

function HitLine({ hit, checked, onToggle }: { hit: Hit; checked: boolean; onToggle: () => void }) {
  const c = hit.candidate;
  return (
    <label className="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-1 py-0.5 hover:bg-white/60">
      <input type="checkbox" className="size-4 accent-[#1f4d36]" checked={checked} onChange={onToggle} />
      <span className="font-medium">{c.name}</span>
      <Badge color={ROLE_COLORS[c.role]}>{c.role}</Badge>
      <span className="text-xs text-muted-foreground">{[c.primary_phone, c.stage_name, c.interviewer_name, c.current_location].filter(Boolean).join(" · ")}</span>
      {hit.reasons.map((r) => (
        <span key={r} className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", hit.sure ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>
          {hit.sure ? "✓ " : "? "}
          {r}
        </span>
      ))}
    </label>
  );
}
