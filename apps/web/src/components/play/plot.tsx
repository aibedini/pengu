"use client";

import { Hammer, Lock } from "lucide-react";

import { cn } from "@/lib/utils";
import { num } from "@/lib/fa";
import { Art } from "./art";

export type PlotState = "empty" | "occupied" | "building" | "locked";

/** One lot in the safehouse scene: artwork on the ground, level badge, state marks. */
export function Plot({
  art,
  label,
  level,
  state,
  selected,
  ready,
  onSelect,
}: {
  art: string;
  label: string;
  level: number | null;
  state: PlotState;
  selected: boolean;
  /** Something can start here right now. */
  ready: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={label}
      className={cn(
        "group relative flex aspect-square w-full items-center justify-center rounded-2xl transition-transform duration-200 ease-out-expo active:scale-95"
      )}
    >
      {/* selection glow on the ground */}
      <span
        aria-hidden
        className={cn(
          "absolute inset-x-[4%] bottom-[8%] h-[46%] rounded-[50%] transition-opacity",
          selected ? "bg-gold/35 opacity-100 blur-md" : "bg-ice/20 opacity-0 blur-md group-hover:opacity-100"
        )}
      />
      <Art
        src={art}
        size={96}
        className={cn(
          "relative h-auto w-full drop-shadow-[0_6px_8px_rgba(0,0,0,0.55)]",
          state === "locked" && "opacity-50 grayscale",
          state === "building" && "animate-pulse"
        )}
      />
      {state === "locked" && (
        <span className="absolute top-[30%] flex size-7 items-center justify-center rounded-full bg-background/80 text-text-muted">
          <Lock className="size-3.5" aria-hidden />
        </span>
      )}
      {level !== null && (
        <span
          className={cn(
            "absolute -bottom-1 flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full border px-1.5 text-[11px] font-bold tabular-nums",
            selected ? "border-gold bg-gold text-on-gold" : "border-border-strong bg-background/90 text-text-primary"
          )}
        >
          {state === "building" && <Hammer className="size-3" aria-hidden />}
          {num(level)}
        </span>
      )}
      {ready && (
        <span className="absolute top-[22%] end-[16%] size-2.5 rounded-full bg-gold ring-2 ring-background" aria-hidden />
      )}
    </button>
  );
}
