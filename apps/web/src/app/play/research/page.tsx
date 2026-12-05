"use client";

import * as React from "react";
import { BookOpen, Check, Lock, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { ApiError, research } from "@/lib/api";
import type { Tech, TechBranch } from "@/lib/types";
import { branchName, duration, num, researchText as t, techName, techText } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { useNow } from "@/components/play/safehouse-lib";
import { useShell } from "@/components/play/shell-data";
import { useHideout } from "@/components/play/use-hideout";

const BRANCHES: TechBranch[] = ["streets", "brains", "docks"];

/** Handoff page 07: three branches of one-time research, paid with know-how. No fight effects. */
export default function ResearchPage() {
  const shell = useShell();
  const { hideout, fetchedAt, error, refetch } = useHideout();
  const now = useNow();
  const [pending, setPending] = React.useState<string | null>(null);

  if (error && !hideout) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }
  if (!hideout) {
    return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;
  }

  const kh = hideout.knowhow;
  // Know-how keeps coming in between fetches, like the server's accrual.
  const have = Math.floor(kh.amount + (kh.perHour * Math.max(0, now - fetchedAt)) / 3_600_000);
  const name = (key: string) => techName(key, hideout.techs.find((x) => x.key === key)?.name ?? key);

  async function learn(tech: Tech) {
    if (pending) return;
    setPending(tech.key);
    try {
      await research(tech.key);
      toast.success(t.done(techText(tech).name));
      shell.refresh();
      await refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-start gap-3">
        <BookOpen className="mt-1 size-7 shrink-0 text-ice" aria-hidden />
        <div>
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="text-xs text-text-muted">{t.sub}</p>
        </div>
      </header>

      <section className="flex items-center gap-3 rounded-2xl border border-ice/30 bg-surface p-4">
        <Art src="resources/know_how" size={36} />
        <div className="flex-1">
          <p className="text-xs text-text-muted">{t.have}</p>
          <p className="text-2xl font-bold tabular-nums">
            <bdi>{num(have)}</bdi>
          </p>
        </div>
        <p className="text-end text-xs text-text-muted">{kh.perHour > 0 ? t.perHour(num(kh.perHour)) : t.noIncome}</p>
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        {BRANCHES.map((b) => (
          <section key={b} aria-labelledby={`br-${b}`} className="flex flex-col gap-2">
            <h2 id={`br-${b}`} className="text-sm font-semibold text-gold">
              {branchName[b]}
            </h2>
            <ol className="relative flex flex-col gap-2 ps-4 before:absolute before:inset-y-3 before:start-1.5 before:w-px before:bg-border">
              {hideout.techs
                .filter((x) => x.branch === b)
                .map((tech) => {
                  const txt = techText(tech);
                  const locked = tech.missing.length > 0;
                  const short = Math.max(0, tech.cost - have);
                  const state = tech.researched ? "done" : locked ? "locked" : short > 0 ? "short" : "ready";
                  return (
                    <li
                      key={tech.key}
                      className={cn(
                        "relative flex flex-col gap-2 rounded-xl border bg-surface p-3",
                        state === "done" && "border-success/50",
                        state === "ready" && "border-gold/60",
                        state === "short" && "border-border",
                        state === "locked" && "border-border opacity-70"
                      )}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "absolute top-4 -start-[0.9rem] size-2.5 rounded-full ring-2 ring-background",
                          state === "done" ? "bg-success" : state === "ready" ? "bg-gold" : "bg-border-strong"
                        )}
                      />
                      <div className="flex items-start justify-between gap-2">
                        <p className="flex items-center gap-1.5 text-sm font-semibold">
                          {state === "done" && <Check className="size-4 text-success" aria-hidden />}
                          {state === "locked" && <Lock className="size-4 text-text-muted" aria-hidden />}
                          {txt.name}
                        </p>
                        {state !== "done" && (
                          <span className="flex shrink-0 items-center gap-1 text-xs">
                            <Art src="resources/know_how" size={14} />
                            <bdi className="font-semibold tabular-nums">{num(tech.cost)}</bdi>
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-text-muted">{txt.about}</p>
                      <p className="flex items-center gap-1 text-xs text-success">
                        <Sparkles className="size-3.5" aria-hidden /> {txt.effect}
                      </p>
                      {state === "done" ? (
                        <p className="text-xs font-semibold text-success">{t.learned}</p>
                      ) : state === "locked" ? (
                        <p className="text-xs text-text-muted">{t.needs(tech.missing.map(name).join("، "))}</p>
                      ) : (
                        <>
                          {state === "short" && (
                            <p className="text-xs text-text-muted">
                              {t.short(num(short))}
                              {kh.perHour > 0 && ` · ${t.waitFor(duration((short / kh.perHour) * 3600))}`}
                            </p>
                          )}
                          <Button
                            variant={state === "ready" ? "gold" : "secondary"}
                            className="min-h-11"
                            disabled={state !== "ready" || pending !== null}
                            aria-busy={pending === tech.key}
                            onClick={() => learn(tech)}
                          >
                            {pending === tech.key ? "…" : t.learn}
                          </Button>
                        </>
                      )}
                    </li>
                  );
                })}
            </ol>
          </section>
        ))}
      </div>
      <p className="text-xs text-text-muted">{t.noFight}</p>
    </div>
  );
}
