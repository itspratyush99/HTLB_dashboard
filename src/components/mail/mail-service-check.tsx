"use client";

import { useState } from "react";
import { CheckCircle2, Loader2, PlugZap, XCircle } from "lucide-react";
import { checkMailService } from "@/app/(app)/mail/actions";
import { Button } from "@/components/ui/button";
import type { MailerStatus } from "@/lib/mail/apps-script";

/** "Check mail service": is Apps Script reachable, which account sends, emails left today. */
export function MailServiceCheck() {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<MailerStatus | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {status &&
        (status.ok ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-800">
            <CheckCircle2 className="size-3.5" /> Sending from {status.account ?? "the script's account"}
            {status.remainingQuota !== undefined && <> · {status.remainingQuota} left today</>}
          </span>
        ) : (
          <span className="inline-flex max-w-md items-center gap-1.5 rounded-full bg-red-50 px-3 py-1 text-xs text-red-800">
            <XCircle className="size-3.5 shrink-0" /> {status.error}
          </span>
        ))}
      <Button
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setStatus(await checkMailService());
          setBusy(false);
        }}
      >
        {busy ? <Loader2 className="animate-spin" /> : <PlugZap />} Check mail service
      </Button>
    </div>
  );
}
