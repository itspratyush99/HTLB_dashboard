import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { formatDateTime } from "@/lib/dates";
import { ROLE_COLORS } from "@/lib/brand";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Person = { name: string | null; file_name?: string | null; matched_by?: string; role?: string; phone?: string | null; email?: string | null; stage?: string; row?: number; existing?: { phone: string | null; stage: string }[] };
interface Summary {
  stage?: string;
  role?: string | null;
  include_later?: boolean;
  include_similar?: boolean;
  moved?: Person[];
  later?: Person[];
  already?: Person[];
  similar?: Person[];
  ambiguous?: Person[];
  not_found?: Person[];
}

/** Upload History → one stage-list upload (e.g. LOI received). */
export function StageListDetail({ upload }: { upload: Record<string, unknown> & { summary: Summary; uploader?: { full_name: string } | null } }) {
  const s = upload.summary ?? {};
  const role = (r?: string) => (r ? <Badge color={ROLE_COLORS[r]}>{r}</Badge> : "—");
  const tabs: [string, string, Person[], string[], (p: Person) => React.ReactNode[]][] = [
    ["moved", "Moved", s.moved ?? [], ["Name", "Role", "Found by", "Mobile", "Stage before"], (p) => [p.name, role(p.role), p.matched_by, p.phone, p.stage]],
    ["later", s.include_later ? "Moved back from a later stage" : "In a later stage · not changed", s.later ?? [], ["Name", "Role", "Stage"], (p) => [p.name, role(p.role), p.stage]],
    ["similar", s.include_similar ? "Similar name · included" : "Similar name · not changed", s.similar ?? [], ["Name in file", "Name in tracker", "Role", "Stage"], (p) => [p.file_name, p.name, role(p.role), p.stage]],
    ["ambiguous", "More than one match", s.ambiguous ?? [], ["Name in file", "People in tracker"], (p) => [p.name, (p.existing ?? []).map((e) => `${e.stage} · ${e.phone ?? "no mobile"}`).join("  |  ")]],
    ["already", "Already there", s.already ?? [], ["Name", "Role", "Mobile"], (p) => [p.name, role(p.role), p.phone]],
    ["notfound", "Not in tracker", s.not_found ?? [], ["Row", "Name", "Mobile", "Email"], (p) => [p.row, p.name, p.phone, p.email]],
  ];
  const shown = tabs.filter(([key, , list]) => list.length || key === "moved");
  return (
    <>
      <PageHeader
        title={String(upload.file_name)}
        description={`Stage list → ${s.stage ?? "—"}${s.role ? ` · ${s.role} only` : ""} · uploaded ${formatDateTime(String(upload.uploaded_at))} by ${upload.uploader?.full_name ?? "—"}`}
        actions={<Button asChild variant="ghost" size="sm"><Link href="/uploads"><ArrowLeft /> Upload History</Link></Button>}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([
          ["Rows in file", upload.total_rows],
          [`Moved to ${s.stage ?? "—"}`, upload.new_added, "text-emerald-700"],
          ["Already there", upload.duplicates_skipped],
          ["Not changed", upload.unassigned_count],
        ] as [string, unknown, string?][]).map(([label, value, cls]) => (
          <div key={label} className="glass rounded-2xl p-3">
            <div className="text-xs text-muted-foreground">{label}</div>
            <div className={`mt-1 text-xl font-semibold tabular-nums ${cls ?? ""}`}>{String(value ?? 0)}</div>
          </div>
        ))}
      </div>
      <Tabs defaultValue="moved">
        <TabsList className="flex-wrap">
          {shown.map(([key, label, list]) => <TabsTrigger key={key} value={key}>{label} ({list.length})</TabsTrigger>)}
        </TabsList>
        {shown.map(([key, , list, head, row]) => (
          <TabsContent key={key} value={key}>
            {list.length ? (
              <div className="glass overflow-hidden rounded-2xl">
                <Table>
                  <TableHeader><TableRow>{head.map((h) => <TableHead key={h}>{h}</TableHead>)}</TableRow></TableHeader>
                  <TableBody>{list.map((p, i) => <TableRow key={i}>{row(p).map((c, j) => <TableCell key={j}>{c ?? "—"}</TableCell>)}</TableRow>)}</TableBody>
                </Table>
              </div>
            ) : (
              <div className="glass rounded-2xl p-6 text-sm text-muted-foreground">None.</div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}
