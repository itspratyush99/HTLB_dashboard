"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle2, FileSpreadsheet, ListChecks, Loader2, RotateCcw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { readSheet } from "@/lib/naukri/read";
import { findPeopleForList } from "@/lib/interview-list/apply";
import { parseInterviewFile, type FoundPerson, type ListFile, type Pair } from "@/lib/interview-list/parse";
import { planStageList, suggestStage } from "@/lib/stage-list/plan";
import { roleFromFileName } from "@/lib/test-results/parse";
import type { Role } from "@/lib/naukri/types";
import { applyStageList } from "@/lib/stage-list/apply";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dropzone } from "./dropzone";
import { List, RoleTag, Stat } from "./test-results-wizard";

type Stage = { id: number; name: string; position: number; color: string; requires_interviewer: boolean };
type Loaded = { file: File; data: ListFile; found: FoundPerson[]; stages: Stage[] };
type Step =
  | { name: "pick" }
  | { name: "reading"; file: File }
  | { name: "rejected"; file: File; message: string }
  | { name: "preview"; loaded: Loaded }
  | { name: "done"; file: File; uploadId: string; moved: number; stage: string };

const LAST_STAGE_KEY = "ct.stageList.lastStage";

/** Upload a list of people who reached a stage (e.g. LOI received) and move them there. */
export function StageListWizard() {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [step, setStep] = useState<Step>({ name: "pick" });
  const [stageId, setStageId] = useState<number | null>(null);
  const [includeSimilar, setIncludeSimilar] = useState(false);
  const [includeLater, setIncludeLater] = useState(false);
  const [roleScope, setRoleScope] = useState<Role | null>(null);
  const [saving, setSaving] = useState(false);

  async function handleFile(file: File) {
    setStep({ name: "reading", file });
    try {
      const [buffer, st] = await Promise.all([file.arrayBuffer(), supabase.from("stages").select("id, name, position, color, requires_interviewer").order("position")]);
      if (st.error) throw new Error(st.error.message);
      const stages = ((st.data ?? []) as Stage[]).filter((s) => !s.requires_interviewer); // 1:1 has its own upload
      const sheet = readSheet(buffer, file.name);
      const data = parseInterviewFile(sheet);
      if (data.missingColumns.length) return setStep({ name: "rejected", file, message: `No name, mobile or email column found. Columns in this file: ${sheet.headers.join(", ") || "none"}.` });
      if (!data.rows.length) return setStep({ name: "rejected", file, message: "No rows with a name, mobile or email." });
      const found = await findPeopleForList(supabase, data.rows);
      let last: number | null = null;
      try {
        last = Number(localStorage.getItem(LAST_STAGE_KEY)) || null;
      } catch {}
      setStageId(suggestStage(stages, file.name)?.id ?? (stages.some((s) => s.id === last) ? last : null));
      setIncludeSimilar(false);
      setIncludeLater(false);
      setRoleScope(roleFromFileName(file.name));
      setStep({ name: "preview", loaded: { file, data, found, stages } });
    } catch (e) {
      setStep({ name: "rejected", file, message: e instanceof Error ? e.message : String(e) });
    }
  }

  const loaded = step.name === "preview" ? step.loaded : null;
  const target = loaded?.stages.find((s) => s.id === stageId) ?? null;
  const plan = useMemo(
    () => (loaded && target ? planStageList(loaded.data, loaded.found, { target, includeSimilar, role: roleScope }) : null),
    [loaded, target, includeSimilar, roleScope],
  );
  const moveCount = plan ? plan.toMove.length + (includeLater ? plan.later.length : 0) : 0;
  const notChanged = plan ? plan.notFound.length + plan.ambiguous.length + (includeSimilar ? 0 : plan.similar.length) + (includeLater ? 0 : plan.later.length) : 0;

  async function apply() {
    if (!loaded || !plan || !target) return;
    setSaving(true);
    try {
      const r = await applyStageList(supabase, { fileName: loaded.file.name, fileSize: loaded.file.size, file: loaded.data, plan, target, includeLater, includeSimilar, role: roleScope });
      try {
        localStorage.setItem(LAST_STAGE_KEY, String(target.id));
      } catch {}
      toast.success(`${r.moved} moved to ${target.name}`);
      setStep({ name: "done", file: loaded.file, uploadId: r.uploadId, moved: r.moved, stage: target.name });
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  if (step.name === "pick") {
    return (
      <div className="space-y-3">
        <Dropzone onFile={handleFile} onReject={(m) => toast.error(m)} />
        <p className="text-center text-xs text-muted-foreground">
          A CSV or Excel list of people who reached a stage — for example everyone whose <b>LOI was received</b>. People are found by name first, then mobile, then email; any of these columns is enough. Both ZBM and HOS are searched.
        </p>
      </div>
    );
  }

  const file = step.name === "preview" ? step.loaded.file : step.file;
  const nameCell = (p: Pair) =>
    p.row.name && p.row.nameNorm !== p.candidate.name_norm ? (
      <span>{p.candidate.name} <span className="text-xs text-muted-foreground">(file: {p.row.name})</span></span>
    ) : (
      p.candidate.name
    );
  return (
    <div className="flex flex-col gap-6">
      <div className="glass flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <FileSpreadsheet className="size-5 shrink-0 text-emerald-600" />
          <p className="truncate text-sm font-medium">{file.name}</p>
        </div>
        {step.name !== "done" && <Button variant="ghost" size="sm" onClick={() => setStep({ name: "pick" })}><RotateCcw /> Choose another file</Button>}
      </div>

      {step.name === "reading" && <Card><CardContent className="flex items-center gap-3 p-8 text-sm"><Loader2 className="size-5 animate-spin text-primary" /> Reading the file and finding candidates…</CardContent></Card>}
      {step.name === "rejected" && (
        <Card className="border-red-200 bg-red-50/80"><CardContent className="flex items-start gap-3 p-6 text-sm text-red-800"><XCircle className="mt-0.5 size-5 shrink-0" /><div><p className="font-medium">Nothing was changed.</p><p className="mt-1">{step.message}</p></div></CardContent></Card>
      )}

      {step.name === "preview" && loaded && (
        <>
          <div className={cn("glass flex flex-col gap-3 rounded-2xl p-4", !target && "ring-2 ring-[#c9a227]")}>
            <p className="text-sm font-semibold">{loaded.data.rows.length} people in this file. Move them to which stage?</p>
            <div className="flex flex-wrap gap-2">
              {loaded.stages.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStageId(s.id)}
                  className={cn(
                    "inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-medium transition-colors",
                    stageId === s.id ? "border-primary bg-primary text-white" : "border-black/10 bg-white/70 hover:bg-white",
                  )}
                >
                  <span className="size-2.5 rounded-full" style={{ backgroundColor: stageId === s.id ? "#fff" : s.color }} />
                  {s.name}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted-foreground">Look in:</span>
              {([null, "ZBM", "HOS"] as const).map((r) => (
                <button
                  key={r ?? "both"}
                  type="button"
                  onClick={() => setRoleScope(r)}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                    roleScope === r ? "border-primary bg-primary text-white" : "border-black/10 bg-white/70 hover:bg-white",
                  )}
                >
                  {r ?? "ZBM + HOS"}
                </button>
              ))}
              {roleFromFileName(loaded.file.name) && <span className="text-xs text-muted-foreground">(from the file name)</span>}
            </div>
            <p className="text-xs text-muted-foreground">
              Matching by{" "}
              {[
                loaded.data.columns.name && <>name (<i>{loaded.data.columns.name}</i>)</>,
                loaded.data.columns.mobile && <>mobile (<i>{loaded.data.columns.mobile}</i>)</>,
                loaded.data.columns.email && <>email (<i>{loaded.data.columns.email}</i>)</>,
              ].filter(Boolean).map((x, i, a) => <span key={i}>{x}{i < a.length - 1 ? ", then " : "."}</span>)}{" "}
              {!target && !loaded.stages.some((s) => /loi/i.test(s.name) && /rec/i.test(s.name)) && (
                <>No &quot;LOI Received&quot; stage yet — add it in <Link className="text-primary hover:underline" href="/settings">Settings → Hiring stages</Link>, then upload again.</>
              )}
            </p>
          </div>

          {!target && <p className="text-center text-sm text-muted-foreground">Choose the stage to see who moves.</p>}

          {plan && target && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Stat label="Rows in file" value={loaded.data.rows.length + loaded.data.errors.length + loaded.data.duplicatesInFile} />
                <Stat label={`Will move to ${target.name}`} value={moveCount} tone={moveCount ? "positive" : undefined} />
                <Stat label={`Already in ${target.name}`} value={plan.already.length} />
                <Stat label="Not changed (check them)" value={notChanged} tone={notChanged ? "warning" : undefined} />
              </div>

              <Tabs defaultValue="move">
                <TabsList className="flex-wrap">
                  <TabsTrigger value="move">Will move ({plan.toMove.length})</TabsTrigger>
                  {plan.later.length > 0 && <TabsTrigger value="later">In a later stage ({plan.later.length})</TabsTrigger>}
                  {plan.similar.length > 0 && <TabsTrigger value="similar">Similar name ({plan.similar.length})</TabsTrigger>}
                  {plan.ambiguous.length > 0 && <TabsTrigger value="ambiguous">More than one match ({plan.ambiguous.length})</TabsTrigger>}
                  <TabsTrigger value="already">Already there ({plan.already.length})</TabsTrigger>
                  <TabsTrigger value="notfound">Not in tracker ({plan.notFound.length})</TabsTrigger>
                </TabsList>
                <TabsContent value="move">
                  <List
                    head={["Name", "Role", "Found by", "Mobile", "Stage now"]}
                    rows={plan.toMove.map((p) => [nameCell(p), <RoleTag key="r" role={p.candidate.role} />, p.matchedBy, p.candidate.primary_phone ?? "—", p.candidate.stage_name])}
                    empty="Nobody to move."
                  />
                </TabsContent>
                <TabsContent value="later">
                  <label className="mb-3 flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" className="size-4 accent-[#1f4d36]" checked={includeLater} onChange={(e) => setIncludeLater(e.target.checked)} />
                    Move these {plan.later.length} back to {target.name} too
                  </label>
                  <p className="mb-3 text-xs text-muted-foreground">They&apos;re already in a stage after {target.name}, so they&apos;re left there unless ticked.</p>
                  <List head={["Name", "Role", "Stage now"]} rows={plan.later.map((p) => [nameCell(p), <RoleTag key="r" role={p.candidate.role} />, p.candidate.stage_name])} empty="None." />
                </TabsContent>
                <TabsContent value="similar">
                  <label className="mb-3 flex items-center gap-2 text-sm font-medium">
                    <input type="checkbox" className="size-4 accent-[#1f4d36]" checked={includeSimilar} onChange={(e) => setIncludeSimilar(e.target.checked)} />
                    These are the same people — include these {plan.similar.length}
                  </label>
                  <p className="mb-3 text-xs text-muted-foreground">Only the first and last name match (e.g. a middle name is missing). Not changed unless ticked.</p>
                  <List
                    head={["Name in file", "Name in tracker", "Role", "Stage now"]}
                    rows={plan.similar.map((p) => [p.row.name ?? "—", p.candidate.name, <RoleTag key="r" role={p.candidate.role} />, p.candidate.stage_name])}
                    empty="None."
                  />
                </TabsContent>
                <TabsContent value="ambiguous">
                  <p className="mb-3 text-xs text-muted-foreground">More than one person in the tracker has this name and the file has no mobile or email that tells them apart. Move the right one by hand.</p>
                  <List head={["Name in file", "People in tracker"]} rows={plan.ambiguous.map((a) => [a.row.name ?? "—", a.matches.map((m) => `${m.role} · ${m.primary_phone ?? "no mobile"} · ${m.stage_name}`).join("  |  ")])} empty="None." />
                </TabsContent>
                <TabsContent value="already">
                  <List head={["Name", "Role", "Mobile"]} rows={plan.already.map((p) => [nameCell(p), <RoleTag key="r" role={p.candidate.role} />, p.candidate.primary_phone ?? "—"])} empty="None." />
                </TabsContent>
                <TabsContent value="notfound">
                  <p className="mb-3 text-xs text-muted-foreground">Not found by name, mobile or email. Check the spelling, or add them with <b>Add candidate</b> on the All tab.</p>
                  <List head={["Row", "Name", "Mobile", "Email"]} rows={plan.notFound.map((r) => [r.rowNumber, r.name ?? "—", r.phone ?? "—", r.email ?? "—"])} empty="Everyone was found." />
                </TabsContent>
              </Tabs>

              <div className="glass sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
                <p className="text-sm">Move <b>{moveCount}</b> to <b>{target.name}</b>?</p>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => setStep({ name: "pick" })} disabled={saving}>Cancel</Button>
                  <Button onClick={apply} disabled={saving || !moveCount}>
                    {saving ? <Loader2 className="animate-spin" /> : <ArrowRight />} Move {moveCount}
                  </Button>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {step.name === "done" && (
        <Card className="border-emerald-200 bg-emerald-50/80">
          <CardContent className="flex flex-col gap-4 p-6">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="size-6 text-emerald-600" />
              <div>
                <p className="font-semibold">{step.moved} moved to {step.stage}</p>
                <p className="text-sm text-muted-foreground">Saved in Upload History and the Activity Log.</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline"><Link href={`/uploads/${step.uploadId}`}>View details</Link></Button>
              <Button asChild variant="outline"><Link href="/all">Go to All</Link></Button>
              <Button onClick={() => setStep({ name: "pick" })}><ListChecks /> Upload another list</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
