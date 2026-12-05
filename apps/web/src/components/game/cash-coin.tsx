import { Coins } from "lucide-react";

import { cn } from "@/lib/utils";

const sizes = {
  sm: { disc: "size-5", icon: "size-3", text: "text-sm" },
  md: { disc: "size-6", icon: "size-3.5", text: "text-base" },
  lg: { disc: "size-8", icon: "size-4.5", text: "text-lg" },
} as const;

export function formatCoins(amount: number) {
  return new Intl.NumberFormat("fa-IR").format(amount);
}

/** Gold cash-coin glyph + amount. Cash coins are withdrawable value. */
export function CashCoin({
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
          "flex items-center justify-center rounded-full border border-cash-coin/50 bg-cash-coin/15 text-cash-coin",
          s.disc
        )}
      >
        <Coins className={s.icon} strokeWidth={2} />
      </span>
      {amount !== undefined && (
        <span className={cn("font-display font-semibold tabular-nums text-cash-coin", s.text)}>
          {formatCoins(amount)}
        </span>
      )}
    </span>
  );
}
