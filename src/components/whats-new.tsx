"use client";

import { Flower2 } from "lucide-react";
import { RELEASES, CURRENT_RELEASE } from "@/lib/releases";
import { formatDate } from "@/lib/dates";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** "What's new": every release, named after a flower, newest first. */
export function WhatsNew({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Flower2 className="size-5 text-[#c9a227]" /> What&apos;s new · {CURRENT_RELEASE.name}
          </DialogTitle>
          <DialogDescription>Every update is named after a flower, A to Z.</DialogDescription>
        </DialogHeader>
        <ol className="flex flex-col gap-4">
          {RELEASES.map((r, i) => (
            <li key={r.name} className="flex gap-3">
              <span
                className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${i === 0 ? "bg-[#1f4d36] text-white" : "bg-black/[0.05] text-muted-foreground"}`}
              >
                {r.name[0]}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold">
                  {r.name} <span className="font-normal text-muted-foreground">· {formatDate(r.date)}</span>
                  {i === 0 && <span className="ml-2 rounded-full bg-[#c9a227]/15 px-2 py-0.5 text-[11px] font-medium text-[#9a7a12]">Current</span>}
                </p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-sm text-muted-foreground">
                  {r.highlights.map((h) => <li key={h}>{h}</li>)}
                </ul>
              </div>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
