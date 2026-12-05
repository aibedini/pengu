import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Deposit } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { faDigitsOf } from "@/lib/fa";

const statusMeta = {
  PENDING: { variant: "default", icon: Clock, label: "منتظر" },
  CONFIRMING: { variant: "ice", icon: Loader2, label: "در حال تأیید" },
  CREDITED: { variant: "success", icon: CheckCircle2, label: "نشست" },
  REJECTED: { variant: "danger", icon: XCircle, label: "رد شد" },
} as const;

/** Deposit row with verification status (PENDING / CONFIRMING / CREDITED / REJECTED). */
export function DepositStatus({
  deposit,
  className,
}: {
  deposit: Deposit;
  className?: string;
}) {
  const meta = statusMeta[deposit.status];
  const Icon = meta.icon;

  return (
    <Card className={cn("flex items-center gap-3 p-4", className)}>
      <div className="min-w-0 flex-1">
        <p className="font-display text-sm font-semibold tabular-nums">
          {deposit.amountUsdt !== null ? `${faDigitsOf(deposit.amountUsdt)} تتر` : "مبلغ معلوم نیست"}
        </p>
        <p dir="ltr" className="mt-0.5 truncate text-end font-mono text-xs text-text-muted">{deposit.txHash}</p>
        {deposit.status === "REJECTED" && deposit.rejectReason && (
          <p className="mt-1 text-xs text-danger">{deposit.rejectReason}</p>
        )}
      </div>
      <Badge variant={meta.variant} className="shrink-0">
        <Icon className={cn(deposit.status === "CONFIRMING" && "animate-spin")} />
        {meta.label}
      </Badge>
    </Card>
  );
}
