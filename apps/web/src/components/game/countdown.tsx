"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { faDigitsOf } from "@/lib/fa";

function msUntilMidnight() {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0);
  return midnight.getTime() - now.getTime();
}

function format(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return faDigitsOf(`${pad(h)}:${pad(m)}:${pad(s)}`);
}

/** Countdown to midnight (00:00 game time — tonight's fight). */
export function Countdown({
  label = "تا قفل شدن دعوا",
  className,
}: {
  label?: string;
  className?: string;
}) {
  const [ms, setMs] = React.useState<number | null>(null);

  React.useEffect(() => {
    const update = () => setMs(msUntilMidnight());
    const frame = requestAnimationFrame(update);
    const id = setInterval(update, 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, []);

  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
        {label}
      </span>
      <span className="font-display text-2xl font-semibold tabular-nums tracking-tight text-ice">
        {ms === null ? "--:--:--" : format(ms)}
      </span>
    </div>
  );
}
