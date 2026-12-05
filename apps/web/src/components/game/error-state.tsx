"use client";

import { TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

/** Contextual error state with retry. */
export function ErrorState({
  title = "یه چیزی گیر کرد",
  message,
  retryLabel = "دوباره امتحان کن",
  onRetry,
  className,
}: {
  title?: string;
  message?: string;
  retryLabel?: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center rounded-2xl border border-danger/30 bg-danger/5 px-6 py-10 text-center",
        className
      )}
    >
      <span className="flex size-12 items-center justify-center rounded-full border border-danger/40 bg-danger/10 text-danger">
        <TriangleAlert className="size-5" strokeWidth={1.5} />
      </span>
      <p className="mt-4 font-display text-base font-semibold tracking-tight">{title}</p>
      {message && <p className="mt-1 max-w-[34ch] text-sm text-text-muted">{message}</p>}
      {onRetry && (
        <Button variant="danger" size="sm" className="mt-5" onClick={onRetry}>
          {retryLabel}
        </Button>
      )}
    </div>
  );
}
