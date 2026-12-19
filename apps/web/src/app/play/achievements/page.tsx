"use client";

import * as React from "react";
import { Check, Lock, Medal } from "lucide-react";

import { dateFa, medalText, medalsText as t, num } from "@/lib/fa";
import type { ProgressResponse } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

type Filter = "all" | "got" | "todo";
type Ach = ProgressResponse["achievements"][number];

function MedalCard({ a }: { a: Ach }) {
  const txt = medalText(a.key, a.title, a.description);
  const got = !!a.unlockedAt;
  return (
    <li
      className={cn(
        "flex flex-col gap-2 rounded-xl border p-3",
        got ? "border-gold/50 bg-gradient-to-b from-gold/10 to-surface" : "border-border bg-surface"
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-12 shrink-0 items-center justify-center rounded-full border-2",
            got ? "border-gold bg-gold/15 text-gold" : "border-border text-text-muted"
          )}
        >
          {got ? <Medal className="size-6" aria-hidden /> : <Lock className="size-5" aria-hidden />}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("text-sm font-bold", !got && "text-text-muted")}>{txt.title}</p>
          <p className="text-xs text-text-muted">{txt.about}</p>
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex items-center gap-2 tabular-nums text-text-muted">
          <span className="inline-flex items-center gap-1">
            <Art src="resources/fish" size={16} /> <bdi>{num(a.rewardFish)}</bdi>
          </span>
          <span className="inline-flex items-center gap-1">
            <Art src="resources/xp" size={16} /> <bdi>{num(a.rewardXp)}</bdi>
          </span>
        </span>
        {got ? (
          <span className="inline-flex items-center gap-1 text-success">
            <Check className="size-3.5" aria-hidden /> {t.on(dateFa(a.unlockedAt!))}
          </span>
        ) : (
          <span className="text-text-muted">{t.locked}</span>
        )}
      </div>
      {!got && (a.need ?? 0) > 1 && (
        <div className="flex items-center gap-2">
          <div
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-background"
            role="progressbar"
            aria-valuenow={a.have ?? 0}
            aria-valuemin={0}
            aria-valuemax={a.need}
            aria-label={txt.title}
          >
            <div className="h-full rounded-full bg-ice" style={{ width: `${((a.have ?? 0) / (a.need ?? 1)) * 100}%` }} />
          </div>
          <span className="shrink-0 text-[11px] tabular-nums text-text-muted">
            {(a.have ?? 0) / (a.need ?? 1) >= 0.8 ? t.close : t.progress(a.have ?? 0, a.need ?? 0)}
          </span>
        </div>
      )}
    </li>
  );
}

/** Handoff 25: every medal, earned or not. The server awards them on its own (no claim step). */
export default function PlayAchievements() {
  const { progress, error, refresh } = useShell();
  const [filter, setFilter] = React.useState<Filter>("all");

  if (!progress) {
    return error ? (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={refresh} />
      </div>
    ) : (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </div>
    );
  }

  const all = progress.achievements;
  const got = all.filter((a) => a.unlockedAt).sort((a, b) => (b.unlockedAt! > a.unlockedAt! ? 1 : -1));
  // Closest medal first, so the next one is always in sight.
  const todo = all.filter((a) => !a.unlockedAt).sort((a, b) => (b.have ?? 0) / (b.need || 1) - (a.have ?? 0) / (a.need || 1));
  const list = filter === "got" ? got : filter === "todo" ? todo : [...got, ...todo];
  const fish = got.reduce((n, a) => n + a.rewardFish, 0);
  const xp = got.reduce((n, a) => n + a.rewardXp, 0);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/profile" back={t.back} title={t.title} sub={t.sub} />

      <section className="flex items-center gap-4 rounded-xl border border-gold/40 bg-gradient-to-b from-surface-elevated to-surface p-4">
        <Art src={`ranks/${progress.rank.key}`} size={56} />
        <div className="flex-1">
          <p className="text-lg font-bold">{t.count(got.length, all.length)}</p>
          <p className="text-xs text-text-muted">{t.earnedTotal(fish, xp)}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-background" aria-hidden>
            <div className="h-full rounded-full bg-gold" style={{ width: `${all.length ? (got.length / all.length) * 100 : 0}%` }} />
          </div>
        </div>
      </section>

      <div role="tablist" aria-label={t.title} className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
        {(
          [
            ["all", t.all, all.length],
            ["got", t.got, got.length],
            ["todo", t.todo, todo.length],
          ] as const
        ).map(([k, label, n]) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={filter === k}
            onClick={() => setFilter(k)}
            className={cn("min-h-11 rounded-lg text-sm font-semibold", filter === k ? "bg-gold text-on-gold" : "text-text-muted hover:text-text-primary")}
          >
            {label} <span className="tabular-nums">({num(n)})</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-text-muted">{t.empty}</p>
      ) : (
        <ul className="grid gap-2 sm:grid-cols-2">
          {list.map((a) => (
            <MedalCard key={a.key} a={a} />
          ))}
        </ul>
      )}
    </div>
  );
}
