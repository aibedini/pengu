"use client";

import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, Gift } from "lucide-react";

import { cn } from "@/lib/utils";
import type { DailyTaskState } from "@/lib/types";
import { Progress } from "@/components/ui/progress";

/** Daily prep task row: checkbox state + progress + reward. */
export function DailyTask({
  task,
  onToggle,
  className,
}: {
  task: DailyTaskState;
  onToggle?: (taskKey: string, completed: boolean) => void;
  className?: string;
}) {
  const rewardParts: string[] = [];
  if (task.reward.xp) rewardParts.push(`${task.reward.xp} XP`);
  if (task.reward.voucherCoins) rewardParts.push(`${task.reward.voucherCoins} vouchers`);
  if (task.reward.prepPoints) rewardParts.push(`+${task.reward.prepPoints} prep`);

  return (
    <div
      className={cn(
        "flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 transition-colors duration-200 ease-out-expo",
        task.completed && "opacity-70",
        className
      )}
    >
      <CheckboxPrimitive.Root
        checked={task.completed}
        onCheckedChange={(checked) => onToggle?.(task.key, checked === true)}
        aria-label={`Mark ${task.title} complete`}
        className={cn(
          "mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md border transition-all duration-200 ease-out-expo",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/50",
          task.completed
            ? "border-ice bg-ice text-on-ice"
            : "border-border-strong bg-surface-elevated hover:border-ice-dim"
        )}
      >
        <CheckboxPrimitive.Indicator>
          <Check className="size-3.5" strokeWidth={3} />
        </CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "font-display text-sm font-semibold tracking-tight",
            task.completed && "text-text-muted line-through"
          )}
        >
          {task.title}
        </p>
        <p className="mt-0.5 text-xs text-text-muted">{task.description}</p>
        {task.target > 1 && (
          <div className="mt-2 flex items-center gap-2">
            <Progress
              value={(task.progress / task.target) * 100}
              className="h-1 flex-1"
            />
            <span className="text-[11px] tabular-nums text-text-muted">
              {task.progress}/{task.target}
            </span>
          </div>
        )}
      </div>

      {rewardParts.length > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-voucher/30 bg-voucher/10 px-2 py-0.5 text-[10px] font-medium text-voucher">
          <Gift className="size-3" />
          {rewardParts.join(" · ")}
        </span>
      )}
    </div>
  );
}
