import { Swords } from "lucide-react";

import { cn } from "@/lib/utils";
import type { PenguinLayer, Stats } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

import { PenguinRenderer } from "./penguin-renderer";
import { StatBar } from "./stat-bar";

/** Penguin identity card: renderer + level + core stats. */
export function PenguinCard({
  name,
  stats,
  layers,
  className,
}: {
  name: string;
  stats: Stats;
  layers: PenguinLayer[];
  className?: string;
}) {
  return (
    <Card className={cn("overflow-hidden", className)}>
      <div className="p-4">
        <PenguinRenderer layers={layers} />
      </div>
      <div className="border-t border-border p-4">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-display text-lg font-semibold tracking-tight">{name}</p>
            <p className="text-xs text-text-muted">Level {stats.level}</p>
          </div>
          <Badge variant="ice">
            <Swords />
            CR {stats.combatRating}
          </Badge>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
          <StatBar label="Power" value={stats.power} tone="combat" />
          <StatBar label="Guard" value={stats.guard} tone="ice" />
          <StatBar label="Speed" value={stats.speed} tone="success" />
          <StatBar label="Tactics" value={stats.tactics} tone="epic" />
        </div>
      </div>
    </Card>
  );
}
