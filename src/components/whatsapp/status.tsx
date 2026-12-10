import { Check, CheckCheck, MessageSquareReply, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WhatsAppStatus } from "@/lib/whatsapp/webhook";

export const WA_STATUS: Record<WhatsAppStatus, { label: string; className: string }> = {
  sent: { label: "Sent", className: "text-slate-600" },
  delivered: { label: "Delivered", className: "text-slate-700" },
  read: { label: "Read", className: "text-sky-600" },
  replied: { label: "Replied", className: "text-emerald-700" },
  failed: { label: "Failed", className: "text-red-700" },
};

/** WhatsApp-style ticks with a word: ✓ Sent, ✓✓ Delivered, blue ✓✓ Read, Replied, Failed. */
export function WhatsAppStatusBadge({ status, className }: { status: WhatsAppStatus; className?: string }) {
  const s = WA_STATUS[status] ?? WA_STATUS.sent;
  const Icon = status === "sent" ? Check : status === "failed" ? XCircle : status === "replied" ? MessageSquareReply : CheckCheck;
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap", s.className, className)}>
      <Icon className="size-3.5" aria-hidden /> {s.label}
    </span>
  );
}
