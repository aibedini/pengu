"use client";

import Link from "next/link";
import { Check, Gift } from "lucide-react";

import type { MissionState } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { missionHref, missionText, num } from "@/lib/fa";

/** One mission: what to do, progress, reward, and claim or go. */
export function MissionRow({ m, busy, onClaim }: { m: MissionState; busy: boolean; onClaim: (key: string) => void }) {
  const href = missionHref[m.key];
  return (
    <Card className={`flex flex-col gap-2 p-3 ${m.ready ? "border-cash-coin/50 bg-cash-coin/5" : ""}`}>
      <div className="flex items-center gap-2 text-sm">
        <span className={`flex-1 ${m.claimed ? "text-text-muted line-through" : ""}`}>{missionText[m.key] ?? m.key}</span>
        <span className="text-xs text-text-muted tabular-nums">
          {num(m.fish)} ماهی • {num(m.xp)} تجربه
        </span>
      </div>
      <div className="flex items-center gap-3">
        <Progress value={(m.progress / m.target) * 100} className="flex-1" />
        <span className="w-10 text-end text-xs tabular-nums">
          {num(m.progress)}/{num(m.target)}
        </span>
        {m.claimed ? (
          <Check className="size-4 text-ice" aria-label="گرفتی" />
        ) : m.ready ? (
          <Button size="sm" disabled={busy} onClick={() => onClaim(m.key)}>
            <Gift /> بگیر
          </Button>
        ) : href ? (
          <Button asChild size="sm" variant="ghost">
            <Link href={href}>برو</Link>
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
