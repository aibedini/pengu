"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Flame, Lock, Medal, Trophy } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimStreak, getProgress } from "@/lib/api";
import type { ProgressResponse } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { cn } from "@/lib/utils";

export default function ProfilePage() {
  const router = useRouter();
  const [p, setP] = React.useState<ProgressResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [claiming, setClaiming] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setP(await getProgress());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the city."));
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  async function claim() {
    setClaiming(true);
    try {
      const res = await claimStreak();
      toast.success(`Day ${res.streak.current}: +${res.rewardFish} fish, +${res.rewardXp} XP`);
      await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not claim");
    } finally {
      setClaiming(false);
    }
  }

  if (loading && !p) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  if (error || !p) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const span = Math.max(1, p.nextLevelXp - p.levelXp);
  const pct = Math.min(100, ((p.xp - p.levelXp) / span) * 100);
  const unlocked = p.achievements.filter((a) => a.unlockedAt).length;
  const week = Array.from({ length: 7 }, (_, i) => i + 1);
  const shownDays = p.streak.claimedToday ? p.streak.current : p.streak.nextDay - 1;
  const weekPos = shownDays % 7 === 0 && shownDays > 0 ? 7 : shownDays % 7;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">PROFILE</h1>
        <Button asChild variant="ghost" size="sm">
          <Link href="/leaderboard">
            <Trophy /> Rankings
          </Link>
        </Button>
      </header>

      {/* Rank */}
      <Card className="flex flex-col gap-3 border-ice/30 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 font-display text-sm font-bold tabular-nums text-ice">
            {p.level}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted">Rank</p>
            <p className="font-display text-lg font-bold tracking-tight">{p.rank.title}</p>
          </div>
          {p.nextRank && (
            <span className="text-right text-[11px] text-text-muted">
              {p.nextRank.title}
              <br />
              at level {p.nextRank.minLevel}
            </span>
          )}
        </div>
        <Progress value={pct} />
        <p className="text-xs tabular-nums text-text-muted">
          {p.xp - p.levelXp} / {span} XP to level {p.level + 1}
        </p>
      </Card>

      {/* Streak */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            <Flame className="size-3.5 text-cash-coin" /> Daily streak
          </span>
          <span className="text-xs tabular-nums text-text-muted">best {p.streak.best}</span>
        </div>
        <ol className="grid grid-cols-7 gap-1.5" aria-label="This week">
          {week.map((d) => (
            <li
              key={d}
              className={cn(
                "flex aspect-square flex-col items-center justify-center rounded-lg border text-[11px] font-semibold tabular-nums",
                d <= weekPos ? "border-cash-coin/40 bg-cash-coin/10 text-cash-coin" : "border-border text-text-muted",
                d === 7 && "border-dashed"
              )}
            >
              {d <= weekPos ? <Check className="size-3.5" /> : d}
            </li>
          ))}
        </ol>
        {p.streak.claimedToday ? (
          <p className="text-center text-xs text-text-muted">
            Claimed for today. Come back tomorrow for +{p.streak.nextFish} fish.
          </p>
        ) : (
          <Button onClick={claim} disabled={claiming} size="lg">
            <Flame /> Claim day {p.streak.nextDay}: +{p.streak.nextFish} fish, +{p.streak.nextXp} XP
          </Button>
        )}
      </Card>

      {/* Achievements */}
      <section aria-label="Achievements" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Achievements</span>
          <span className="text-xs tabular-nums text-text-muted">
            {unlocked}/{p.achievements.length}
          </span>
        </div>
        <Card className="divide-y divide-border overflow-hidden">
          {p.achievements.map((a) => (
            <div key={a.key} className={cn("flex items-center gap-3 px-4 py-3", !a.unlockedAt && "opacity-60")}>
              <span
                className={cn(
                  "flex size-10 shrink-0 items-center justify-center rounded-xl border",
                  a.unlockedAt ? "border-cash-coin/40 bg-cash-coin/10 text-cash-coin" : "border-border bg-surface-elevated text-text-muted"
                )}
              >
                {a.unlockedAt ? <Medal className="size-4" strokeWidth={1.5} /> : <Lock className="size-4" strokeWidth={1.5} />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold tracking-tight">{a.title}</p>
                <p className="text-xs text-text-muted">{a.description}</p>
              </div>
              <Badge variant={a.unlockedAt ? "gold" : "default"}>+{a.rewardFish} fish</Badge>
            </div>
          ))}
        </Card>
      </section>
    </main>
  );
}
