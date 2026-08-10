import { Ticket } from "lucide-react";

import { cn } from "@/lib/utils";

import { formatCoins } from "./cash-coin";

const sizes = {
  sm: { disc: "size-5", icon: "size-3", text: "text-sm" },
  md: { disc: "size-6", icon: "size-3.5", text: "text-base" },
  lg: { disc: "size-8", icon: "size-4.5", text: "text-lg" },
} as const;

/**
 * Silver voucher-coin glyph + amount.
 * Voucher coins are never withdrawable/stakeable (contract rule).
 */
export function VoucherCoin({
  amount,
  size = "md",
  className,
}: {
  amount?: number;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const s = sizes[size];
  return (
    <span className={cn("inline-flex items-center gap-1.5", className)}>
      <span
        aria-hidden
        className={cn(
          "flex items-center justify-center rounded-full border border-voucher/40 bg-voucher/10 text-voucher",
          s.disc
        )}
      >
        <Ticket className={s.icon} strokeWidth={2} />
      </span>
      {amount !== undefined && (
        <span className={cn("font-display font-semibold tabular-nums text-voucher", s.text)}>
          {formatCoins(amount)}
        </span>
      )}
    </span>
  );
}
