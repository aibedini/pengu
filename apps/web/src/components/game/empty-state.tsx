import { Snowflake, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** Composed empty state with a clear path to populate. */
export function EmptyState({
  icon: Icon = Snowflake,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-2xl border border-dashed border-border-strong bg-surface px-6 py-10 text-center",
        className
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-full border border-border bg-surface-elevated text-text-muted">
        <Icon className="size-5" strokeWidth={1.5} />
      </span>
      <p className="mt-4 font-display text-base font-semibold tracking-tight">{title}</p>
      {description && (
        <p className="mt-1 max-w-[30ch] text-sm text-text-muted">{description}</p>
      )}
      {actionLabel && onAction && (
        <Button variant="secondary" size="sm" className="mt-5" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
