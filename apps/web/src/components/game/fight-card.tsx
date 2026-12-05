import { Swords } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FightSummary } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { signed as signedFa } from "@/lib/fa";

const resultText = { WIN: "بردی", LOSS: "باختی", DRAW: "مساوی" } as const;

const resultBadge = {
  WIN: "success",
  LOSS: "combat",
  DRAW: "default",
} as const;

function signed(value: number, suffix = "") {
  return `${signedFa(value)}${suffix}`;
}

/** Compact fight history row. */
export function FightCard({
  fight,
  opponent,
  className,
}: {
  fight: FightSummary;
  opponent?: string;
  className?: string;
}) {
  const date = new Date(fight.foughtAt);

  return (
    <Card className={cn("flex items-center gap-3 p-4", className)}>
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
        <Swords className="size-4" strokeWidth={1.5} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <Badge variant={resultBadge[fight.result]}>{resultText[fight.result]}</Badge>
          {opponent && (
            <span className="truncate text-sm text-text-muted">با {opponent}</span>
          )}
        </div>
        <p className="mt-1 text-xs tabular-nums text-text-muted">
          {date.toLocaleDateString("fa-IR", { month: "long", day: "numeric" })}
        </p>
      </div>

      <div className="shrink-0 text-end text-sm tabular-nums">
        <p className={cn("font-display font-semibold", fight.coinsDelta >= 0 ? "text-success" : "text-combat")}>
          {signed(fight.coinsDelta)} سکه
        </p>
        <p className="text-xs text-text-muted">
          {signed(fight.ratingDelta, " رتبه")} • {signed(fight.xpDelta, " امتیاز")}
        </p>
      </div>
    </Card>
  );
}
