"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crown, Flame, PlayCircle, SearchX, TrendingUp } from "lucide-react";

import { ApiError, getLeaderboard, getLeaderboardMe } from "@/lib/api";
import type { LeaderboardEntry, LeaderboardPeriod } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { cn } from "@/lib/utils";
import { num } from "@/lib/fa";

const periods: { key: LeaderboardPeriod; label: string; icon: typeof Crown }[] = [
  { key: "global", label: "کل", icon: Crown },
  { key: "weekly", label: "این هفته", icon: TrendingUp },
  { key: "streak", label: "برد پشت سر هم", icon: Flame },
];

function medalFor(rank: number): string {
  if (rank === 1) return "text-amber-400";
  if (rank === 2) return "text-slate-300";
  if (rank === 3) return "text-amber-700";
  return "text-text-muted";
}

function EntryRow({ entry }: { entry: LeaderboardEntry }) {
  return (
    <div className={cn("flex items-center gap-3 px-4 py-3", entry.isCurrentUser && "bg-ice/5")}>
      <span className={cn("w-8 shrink-0 text-center font-display text-sm font-bold tabular-nums", medalFor(entry.rank))}>{num(entry.rank)}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-sm font-semibold tracking-tight">
          {entry.username}
          {entry.isCurrentUser && <Badge variant="ice" className="ms-2">خودت</Badge>}
        </p>
        <p className="text-[11px] tabular-nums text-text-muted">
          سطح {num(entry.level)} • قدرت {num(entry.combatRating)} • {num(entry.wins)} برد، {num(entry.losses)} باخت، {num(entry.draws)} مساوی • {num(entry.winRate)}٪ برد
          {entry.streak > 0 && <span className="text-amber-400/80"> • 🔥{num(entry.streak)}</span>}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="font-mono text-sm font-bold tabular-nums">{num(entry.rating)}</span>
        {entry.lastFightId && (
          <Button asChild variant="ghost" size="icon-sm" aria-label="فیلم دعوا رو ببین">
            <Link href={`/battle/result/${entry.lastFightId}`}><PlayCircle className="size-4" /></Link>
          </Button>
        )}
      </div>
    </div>
  );
}

export default function LeaderboardPage() {
  const router = useRouter();
  const [period, setPeriod] = React.useState<LeaderboardPeriod>("global");
  const [entries, setEntries] = React.useState<LeaderboardEntry[]>([]);
  const [me, setMe] = React.useState<LeaderboardEntry | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [board, myRow] = await Promise.all([
        getLeaderboard(period, 50),
        getLeaderboardMe(period),
      ]);
      setEntries(board.entries);
      setMe(myRow);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "NETWORK")
      );
    } finally {
      setLoading(false);
    }
  }, [period, router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  if (loading && entries.length === 0) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  if (error) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={refetch} />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">بهترین‌ها</h1>
        <Button asChild variant="ghost" size="sm">
          <Link href="/home">خونه</Link>
        </Button>
      </header>

      {/* Your rank — always visible */}
      {me && me.rank > 0 && (
        <Card className="flex items-center gap-3 border-ice/30 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
            <Crown className="size-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted">رتبه‌ی تو</p>
            <p className="font-display text-lg font-bold tabular-nums">
              نفر {num(me.rank)} <span className="text-sm font-normal text-text-muted">• {num(me.rating)} امتیاز</span>
            </p>
          </div>
          <span className="text-xs tabular-nums text-text-muted">{num(me.wins)} برد، {num(me.losses)} باخت، {num(me.draws)} مساوی</span>
        </Card>
      )}

      <Tabs value={period} onValueChange={(v) => setPeriod(v as LeaderboardPeriod)}>
        <TabsList className="w-full">
          {periods.map(({ key, label, icon: Icon }) => (
            <TabsTrigger key={key} value={key} className="flex-1">
              <Icon className="size-3.5" /> {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Card className="divide-y divide-border overflow-hidden">
        {entries.length === 0 && (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <SearchX className="size-6 text-text-muted" />
            <p className="text-sm text-text-muted">هنوز کسی تو این جدول نیست. اولین دعوا که بشه، اینجا پر می‌شه.</p>
          </div>
        )}
        {entries.map((entry) => (
          <EntryRow key={entry.rank + entry.username} entry={entry} />
        ))}
      </Card>

      {me && me.rank > 50 && (
        <p className="pb-2 text-center text-[10px] text-text-muted/60">تو کل بازی نفر {num(me.rank)} هستی</p>
      )}
    </main>
  );
}
