import { Minus, Trophy, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FightSummary } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { signed as signedFa } from "@/lib/fa";

const treatments = {
  WIN: {
    icon: Trophy,
    label: "بردی!",
    tone: "text-success",
    ring: "border-success/40 bg-success/10",
  },
  LOSS: {
    icon: X,
    label: "باختی",
    tone: "text-combat",
    ring: "border-combat/40 bg-combat/10",
  },
  DRAW: {
    icon: Minus,
    label: "مساوی شد",
    tone: "text-text-muted",
    ring: "border-border-strong bg-surface-elevated",
  },
} as const;

function signed(value: number) {
  return signedFa(value);
}

/** Full fight result treatment (WIN / LOSS / DRAW) with outcome deltas. */
export function FightResult({
  fight,
  className,
}: {
  fight: FightSummary;
  className?: string;
}) {
  const t = treatments[fight.result];
  const Icon = t.icon;

  return (
    <Card className={cn("overflow-hidden p-6 text-center", className)}>
      <span
        className={cn(
          "mx-auto flex size-16 items-center justify-center rounded-full border",
          t.ring,
          t.tone
        )}
      >
        <Icon className="size-7" strokeWidth={1.5} />
      </span>
      <p
        className={cn(
          "mt-4 font-display text-3xl font-bold uppercase tracking-[0.12em]",
          t.tone
        )}
      >
        {t.label}
      </p>
      <p className="mt-1 text-sm text-text-muted">دعوای نصفه‌شب</p>

      <Separator className="my-5" />

      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["سکه", fight.coinsDelta],
            ["رتبه", fight.ratingDelta],
            ["امتیاز", fight.xpDelta],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p
              className={cn(
                "font-display text-xl font-semibold tabular-nums",
                value > 0 ? "text-success" : value < 0 ? "text-combat" : "text-text-muted"
              )}
            >
              {signed(value)}
            </p>
            <p className="mt-0.5 text-[11px] font-medium tracking-[0.16em] text-text-muted">
              {label}
            </p>
          </div>
        ))}
      </div>
    </Card>
  );
}
