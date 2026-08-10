import Image from "next/image";
import { Check, Package } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Currency, InventoryItem } from "@/lib/types";
import { Card } from "@/components/ui/card";

import { CashCoin } from "./cash-coin";
import { RarityBadge } from "./rarity-badge";
import { VoucherCoin } from "./voucher-coin";

const statLabels: Record<string, string> = {
  power: "PWR",
  guard: "GRD",
  speed: "SPD",
  tactics: "TAC",
};

/** Equipment / inventory / market item card. */
export function EquipmentCard({
  item,
  price,
  currency,
  comparison,
  className,
}: {
  item: InventoryItem;
  price?: number;
  currency?: Currency;
  /** stat deltas vs currently equipped item (market) */
  comparison?: Partial<Record<"power" | "guard" | "speed" | "tactics", number>> | null;
  className?: string;
}) {
  const stats = comparison ?? item.stats;
  const statEntries = Object.entries(stats).filter(([, v]) => v !== undefined && v !== 0);

  return (
    <Card
      className={cn(
        "flex items-center gap-3 p-3",
        item.equipped && "border-ice/30",
        className
      )}
    >
      <div className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-elevated">
        {item.assetUrl ? (
          <Image src={item.assetUrl} alt={item.name} fill className="object-contain p-2" />
        ) : (
          <Package className="size-6 text-text-muted" strokeWidth={1.5} />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-display text-sm font-semibold tracking-tight">
            {item.name}
          </p>
          {item.equipped && (
            <span className="inline-flex items-center gap-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-ice">
              <Check className="size-3" /> Equipped
            </span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <RarityBadge rarity={item.rarity} />
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-text-muted">
            {item.slot}
          </span>
        </div>
        {statEntries.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-2">
            {statEntries.map(([key, value]) => (
              <span
                key={key}
                className={cn(
                  "text-xs tabular-nums",
                  comparison
                    ? value! > 0
                      ? "text-success"
                      : "text-combat"
                    : "text-text-muted"
                )}
              >
                {comparison && value! > 0 ? "+" : ""}
                {value} {statLabels[key] ?? key.toUpperCase()}
              </span>
            ))}
          </div>
        )}
        {item.effect && (
          <p className="mt-1.5 line-clamp-2 text-xs text-text-muted">{item.effect}</p>
        )}
      </div>

      {price !== undefined && currency && (
        <div className="shrink-0">
          {currency === "CASH_COINS" ? (
            <CashCoin amount={price} size="sm" />
          ) : (
            <VoucherCoin amount={price} size="sm" />
          )}
        </div>
      )}
    </Card>
  );
}
