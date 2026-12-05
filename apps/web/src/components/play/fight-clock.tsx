"use client";

import { duration } from "@/lib/fa";
import { useNow } from "./safehouse-lib";
import { useShell } from "./shell-data";

/** Time left until tonight's fight, on the server's countdown (game time, not the device clock). */
export function FightClock({ className }: { className?: string }) {
  const { fightAt } = useShell();
  const now = useNow();
  if (fightAt === null) return <span className={className}>…</span>;
  return (
    <bdi className={className} suppressHydrationWarning>
      {duration(Math.max(0, (fightAt - now) / 1000))}
    </bdi>
  );
}
