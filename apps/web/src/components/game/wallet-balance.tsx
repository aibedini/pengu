import { Lock } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Balances } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";

import { CashCoin, formatCoins } from "./cash-coin";
import { VoucherCoin } from "./voucher-coin";

/** Wallet balances: cash coins (withdrawable) + voucher coins (never withdrawable) + reserved. */
export function WalletBalance({
  balances,
  compact = false,
  className,
}: {
  balances: Balances;
  compact?: boolean;
  className?: string;
}) {
  if (compact) {
    return (
      <div className={cn("inline-flex items-center gap-3", className)}>
        <CashCoin amount={balances.cashCoins} size="sm" />
        <VoucherCoin amount={balances.voucherCoins} size="sm" />
      </div>
    );
  }

  return (
    <Card className={cn("p-4", className)}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            Cash Coins
          </p>
          <CashCoin amount={balances.cashCoins} size="lg" className="mt-1" />
        </div>
        <Separator orientation="vertical" className="h-10" />
        <div className="text-right">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            Vouchers
          </p>
          <VoucherCoin amount={balances.voucherCoins} size="lg" className="mt-1" />
        </div>
      </div>
      {balances.reservedCashCoins > 0 && (
        <p className="mt-3 flex items-center gap-1.5 border-t border-border pt-3 text-xs text-text-muted">
          <Lock className="size-3" />
          <span className="tabular-nums">{formatCoins(balances.reservedCashCoins)}</span>
          reserved for tonight&apos;s fight / pending withdrawals
        </p>
      )}
    </Card>
  );
}
