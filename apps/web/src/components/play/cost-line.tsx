import { Clock } from "lucide-react";

import type { GoodKey } from "@/lib/types";
import { duration, goodName, num, short } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Art } from "./art";
import { goodArt } from "./hud";

/** Cost chips: red when short, with build time. */
export function CostLine({
  cost,
  seconds,
  stock,
  className,
}: {
  cost: Record<string, number>;
  seconds?: number;
  stock: (k: GoodKey) => number;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-wrap items-center gap-1.5 text-xs", className)}>
      {(Object.entries(cost) as [GoodKey, number][]).map(([k, v]) => {
        const short_ = stock(k) < v;
        return (
          <li
            key={k}
            className={cn(
              "flex min-h-8 items-center gap-1 rounded-lg border px-2",
              short_ ? "border-danger/50 bg-danger/10 text-danger" : "border-border bg-background/50"
            )}
          >
            <Art src={goodArt[k]} size={16} />
            <bdi className="font-semibold tabular-nums">{short(v)}</bdi>
            <span className="sr-only">
              {goodName[k]} {num(v)}
              {short_ ? "، کم داری" : ""}
            </span>
          </li>
        );
      })}
      {seconds !== undefined && (
        <li className="flex min-h-8 items-center gap-1 rounded-lg border border-border bg-background/50 px-2 text-text-muted">
          <Clock className="size-3.5" aria-hidden />
          <bdi className="tabular-nums">{duration(seconds)}</bdi>
        </li>
      )}
    </ul>
  );
}
