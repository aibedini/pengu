"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { num } from "@/lib/fa";

const tones = {
  ice: "bg-ice",
  combat: "bg-combat",
  success: "bg-success",
  gold: "bg-cash-coin",
  epic: "bg-epic",
} as const;

/** Animated stat bar — fills from zero on mount via transform-safe width transition. */
export function StatBar({
  label,
  value,
  max = 100,
  tone = "ice",
  className,
}: {
  label: string;
  value: number;
  max?: number;
  tone?: keyof typeof tones;
  className?: string;
}) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const [width, setWidth] = React.useState(0);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => setWidth(pct));
    return () => cancelAnimationFrame(frame);
  }, [pct]);

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
          {label}
        </span>
        <span className="font-display text-sm font-semibold tabular-nums text-text-primary">
          {num(value)}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-700 ease-out-expo",
            tones[tone]
          )}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}
