"use client";

import { Minus, Plus } from "lucide-react";

import { digitsOnly, faDigitsOf } from "@/lib/fa";

/** Whole-number input with − / + buttons (44 px), Persian digits shown, Latin digits accepted. */
export function Stepper({
  id,
  value,
  onChange,
  min = 0,
  max,
  label,
}: {
  id: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max?: number;
  label: string;
}) {
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(max, n));
  return (
    <div className="flex items-center gap-1" role="group" aria-label={label}>
      <button
        type="button"
        onClick={() => onChange(clamp(value - 1))}
        disabled={value <= min}
        aria-label="یکی کمتر"
        className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface-elevated disabled:opacity-40"
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <input
        id={id}
        inputMode="numeric"
        value={faDigitsOf(value)}
        onChange={(e) => onChange(clamp(Number(digitsOnly(e.target.value) || 0)))}
        className="h-11 w-20 rounded-xl border border-border bg-background text-center text-base font-semibold tabular-nums"
      />
      <button
        type="button"
        onClick={() => onChange(clamp(value + 1))}
        disabled={max !== undefined && value >= max}
        aria-label="یکی بیشتر"
        className="flex size-11 items-center justify-center rounded-xl border border-border bg-surface-elevated disabled:opacity-40"
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}
