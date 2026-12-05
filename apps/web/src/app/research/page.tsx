"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Lightbulb, Lock, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getHideout, research } from "@/lib/api";
import type { Hideout, Tech, TechBranch } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { compact, formatDuration } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { branchName, num, techName, techText } from "@/lib/fa";

const branches: { key: TechBranch; label: string; blurb: string }[] = [
  { key: "streets", label: branchName.streets, blurb: "پول و تولید" },
  { key: "brains", label: branchName.brains, blurb: "فوت‌وفن و کاغذبازی" },
  { key: "docks", label: branchName.docks, blurb: "انبار و قاچاق" },
];

function useNow(intervalMs = 1000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

function clientNow() {
  return Date.now();
}

export default function ResearchPage() {
  const router = useRouter();
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [fetchedAt, setFetchedAt] = React.useState(0);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState<string | null>(null);
  const now = useNow();

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setHideout(await getHideout());
      setFetchedAt(clientNow());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  async function start(t: Tech) {
    setBusy(t.key);
    try {
      setHideout(await research(t.key));
      setFetchedAt(clientNow());
      toast.success(`«${techText(t).name}» رو یاد گرفتی!`, { description: techText(t).effect });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "یاد گرفتن نشد. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  if (loading && !hideout) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  if (error || !hideout) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const perHour = hideout.knowhow.perHour;
  const knowhow = hideout.knowhow.amount + (perHour * Math.max(0, now - fetchedAt)) / 3_600_000;
  const done = hideout.techs.filter((t) => t.researched).length;
  const nameOf = (key: string) => techName(key, hideout.techs.find((t) => t.key === key)?.name ?? key);
  const hasCountingRoom = hideout.options.some((o) => o.building === "counting_room" && o.level > 0);

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">ترفندها</h1>
          <p className="text-xs text-text-muted">
            {num(done)} از {num(hideout.techs.length)} یاد گرفتی • ساختمون تازه و درآمد بیشتر
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/hideout">
            <Warehouse /> مخفیگاه
          </Link>
        </Button>
      </header>

      <Card className="flex items-center gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
          <Lightbulb className="size-5 text-ice" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-lg font-semibold tabular-nums">{compact(knowhow)} فوت‌وفن</p>
          <p className="text-xs text-text-muted">
            {perHour > 0
              ? `ساعتی ${num(perHour)} تا از اتاق حساب‌وکتاب میاد`
              : "برای فوت‌وفن، تو مخفیگاه یه اتاق حساب‌وکتاب بساز."}
          </p>
        </div>
        {!hasCountingRoom && (
          <Button asChild size="sm" variant="secondary">
            <Link href="/hideout">بساز</Link>
          </Button>
        )}
      </Card>

      {branches.map((b) => (
        <section key={b.key} aria-label={b.label} className="flex flex-col gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            {b.label} • {b.blurb}
          </span>
          {hideout.techs
            .filter((t) => t.branch === b.key)
            .map((t) => {
              const locked = t.missing.length > 0;
              const short = Math.max(0, t.cost - knowhow);
              return (
                <Card key={t.key} className={cn("flex flex-col gap-2 p-4", locked && !t.researched && "opacity-70")}>
                  <div className="flex items-start gap-3">
                    <span
                      className={cn(
                        "flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated",
                        t.researched && "text-success"
                      )}
                    >
                      {t.researched ? <Check className="size-5" /> : locked ? <Lock className="size-4" /> : <Lightbulb className="size-5" strokeWidth={1.5} />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-sm font-semibold tracking-tight">{techText(t).name}</p>
                      <p className="text-xs text-text-muted">{techText(t).about}</p>
                      <p className="mt-1 text-xs">{techText(t).effect}</p>
                    </div>
                  </div>
                  {t.requires.length > 0 && !t.researched && (
                    <p className="flex flex-wrap gap-x-3 text-[11px]">
                      {t.requires.map((r) => {
                        const met = !t.missing.includes(r);
                        return (
                          <span key={r} className={cn("inline-flex items-center gap-1", met ? "text-success" : "text-danger")}>
                            {met ? <Check className="size-3" /> : <Lock className="size-3" />}
                            {nameOf(r)}
                          </span>
                        );
                      })}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-3">
                    {t.researched ? (
                      <Badge variant="success">یاد گرفتی</Badge>
                    ) : (
                      <span className={cn("flex items-center gap-1 text-xs tabular-nums", short > 0 ? "text-danger" : "text-text-muted")}>
                        <Lightbulb className="size-3" /> {compact(t.cost)}
                        {short > 0 && perHour > 0 && (
                          <span className="text-text-muted"> • {formatDuration((short / perHour) * 3600)} دیگه جور می‌شه</span>
                        )}
                      </span>
                    )}
                    {!t.researched && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={locked || short > 0 || busy !== null}
                        onClick={() => start(t)}
                      >
                        یاد بگیر
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
        </section>
      ))}
    </main>
  );
}
