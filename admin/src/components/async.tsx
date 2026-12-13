"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, Inbox } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { errorText } from "@/lib/fa";

/** Loads data once and again on reload(); keeps the last good value while reloading. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    let live = true;
    fnRef.current().then(
      (v) => {
        if (!live) return;
        setData(v);
        setError(null);
      },
      (e) => {
        if (live) setError(errorText(e));
      },
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}

export function Loading({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-16" />
      ))}
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-red-500/30 bg-red-500/5 p-4 text-sm text-red-300">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-4" />
        نشد: {message}
      </div>
      {onRetry ? (
        <Button size="sm" variant="outline" onClick={onRetry}>
          دوباره امتحان کن
        </Button>
      ) : null}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">
      <Inbox className="size-6 opacity-60" />
      {children}
    </div>
  );
}

/** A soft explainer box at the top of a page: what this page is for. */
export function Explain({ children }: { children: React.ReactNode }) {
  return <div className="mb-5 rounded-md border border-sky-500/20 bg-sky-500/5 p-3 text-sm leading-7 text-sky-100/90">{children}</div>;
}
