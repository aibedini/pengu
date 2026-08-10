import { Ban, CheckCircle2, Clock, Eye, Radio, ThumbsUp, XCircle } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Withdrawal, WithdrawalStatus as WithdrawalStatusType } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

import { formatCoins } from "./cash-coin";

const statusMeta: Record<
  WithdrawalStatusType,
  { variant: "default" | "ice" | "success" | "danger"; icon: typeof Clock; label: string; spin?: boolean }
> = {
  REQUESTED: { variant: "default", icon: Clock, label: "Requested" },
  PENDING_REVIEW: { variant: "ice", icon: Eye, label: "In review" },
  APPROVED: { variant: "ice", icon: ThumbsUp, label: "Approved" },
  BROADCAST: { variant: "ice", icon: Radio, label: "Broadcasting", spin: true },
  CONFIRMED: { variant: "success", icon: CheckCircle2, label: "Confirmed" },
  REJECTED: { variant: "danger", icon: XCircle, label: "Rejected" },
  CANCELLED: { variant: "default", icon: Ban, label: "Cancelled" },
};

/** Withdrawal row across the full pipeline (REQUESTED … CONFIRMED / REJECTED / CANCELLED). */
export function WithdrawStatus({
  withdrawal,
  className,
}: {
  withdrawal: Withdrawal;
  className?: string;
}) {
  const meta = statusMeta[withdrawal.status];
  const Icon = meta.icon;

  return (
    <Card className={cn("flex items-center gap-3 p-4", className)}>
      <div className="min-w-0 flex-1">
        <p className="font-display text-sm font-semibold tabular-nums">
          {formatCoins(withdrawal.amountCoins)} coins
          <span className="ml-1.5 text-xs font-normal text-text-muted">
            ≈ {withdrawal.amountUsdt} USDT · fee {withdrawal.feeUsdt}
          </span>
        </p>
        {withdrawal.txHash && (
          <p className="mt-0.5 truncate font-mono text-xs text-text-muted">
            {withdrawal.txHash}
          </p>
        )}
      </div>
      <Badge variant={meta.variant} className="shrink-0">
        <Icon className={cn(meta.spin && "animate-glow-pulse")} />
        {meta.label}
      </Badge>
    </Card>
  );
}
