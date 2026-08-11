"use client";

import { useEffect, useState } from "react";
import { getPenguin } from "@/lib/mock/api-ext";
import type { PenguinInspection, StatBlock } from "@/lib/types-ext";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const STAT_KEYS = ["power", "guard", "speed", "tactics"] as const;
const STAT_LABELS: Record<(typeof STAT_KEYS)[number], string> = {
  power: "Power",
  guard: "Guard",
  speed: "Speed",
  tactics: "Tactics",
};

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{children}</div>
    </div>
  );
}

function Delta({ value }: { value: number }) {
  return (
    <span
      className={`font-mono tabular-nums ${
        value > 0 ? "text-emerald-400" : value < 0 ? "text-red-400" : "text-muted-foreground"
      }`}
    >
      {value > 0 ? `+${value}` : value}
    </span>
  );
}

function formatModifiers(m: StatBlock): string {
  const parts = STAT_KEYS.filter((k) => m[k] !== 0).map(
    (k) => `${m[k] > 0 ? "+" : ""}${m[k]} ${k.toUpperCase()}`,
  );
  return parts.length ? parts.join(" · ") : "—";
}

export function PenguinTab({ userId }: { userId: string }) {
  const [data, setData] = useState<PenguinInspection | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getPenguin(userId)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Failed to load penguin"));
  }, [userId]);

  if (error) {
    return <div className="rounded-md border p-6 text-sm text-red-400">{error}</div>;
  }

  if (!data) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-48" />
        <Skeleton className="h-48" />
        <Skeleton className="h-40 lg:col-span-2" />
      </div>
    );
  }

  const breakdownTotal = data.combatRatingBreakdown.reduce((sum, b) => sum + b.delta, 0);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Stats — base vs final</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Stat</TableHead>
                  <TableHead className="text-right">Base</TableHead>
                  <TableHead className="text-right">Final</TableHead>
                  <TableHead className="text-right">Δ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {STAT_KEYS.map((k) => (
                  <TableRow key={k}>
                    <TableCell>{STAT_LABELS[k]}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{data.baseStats[k]}</TableCell>
                    <TableCell className="text-right font-mono tabular-nums">{data.finalStats[k]}</TableCell>
                    <TableCell className="text-right">
                      <Delta value={data.finalStats[k] - data.baseStats[k]} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-3">
            <Field label="Level">{data.level}</Field>
            <Field label="Config version">{data.gameConfigVersion}</Field>
            <Field label="Prep bonus">
              {data.dailyPrepBonus.points} pts · +{data.dailyPrepBonus.effectiveBoostPct}% (cap {data.dailyPrepBonus.cap})
            </Field>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-mono text-sm tabular-nums">
            Combat Rating = {data.combatRating}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Source</TableHead>
                  <TableHead className="text-right">Δ</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.combatRatingBreakdown.map((b) => (
                  <TableRow key={b.source}>
                    <TableCell>{b.source}</TableCell>
                    <TableCell className="text-right">
                      <Delta value={b.delta} />
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 font-medium">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">
                    {breakdownTotal}
                    {breakdownTotal !== data.combatRating && (
                      <span className="ml-2 text-xs text-amber-400">
                        (expected {data.combatRating})
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">
            Per-source breakdown answers &quot;why is CR {data.combatRating}?&quot; — sources sum to the total.
          </p>
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-sm">Equipment</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Slot</TableHead>
                  <TableHead>Item</TableHead>
                  <TableHead>Rarity</TableHead>
                  <TableHead>Modifiers</TableHead>
                  <TableHead>Special effect</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.equipment.map((item) => (
                  <TableRow key={item.slot}>
                    <TableCell className="font-mono text-xs uppercase">{item.slot}</TableCell>
                    <TableCell>
                      <div className="font-medium">{item.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{item.itemCode}</div>
                    </TableCell>
                    <TableCell><StatusBadge value={item.rarity} /></TableCell>
                    <TableCell className="font-mono text-xs tabular-nums">{formatModifiers(item.modifiers)}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{item.specialEffect ?? "—"}</TableCell>
                  </TableRow>
                ))}
                {!data.equipment.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="h-20 text-center text-muted-foreground">
                      No equipment equipped.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
