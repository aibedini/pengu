"use client";

import * as React from "react";
import Link from "next/link";
import { Crown, Flame, PlayCircle, TrendingUp, Trophy } from "lucide-react";

import { ApiError, getLeaderboard, getLeaderboardMe } from "@/lib/api";
import type { LeaderboardEntry, LeaderboardPeriod, RankBoardKey } from "@/lib/types";
import { boardText as t, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { RankBoard } from "@/components/play/rank-board";

const BOARDS: RankBoardKey[] = ["raiders", "builders", "gangs", "boss", "families", "donors"];

const PERIODS: { key: LeaderboardPeriod; icon: typeof Crown }[] = [
  { key: "global", icon: Crown },
  { key: "weekly", icon: TrendingUp },
  { key: "streak", icon: Flame },
];
const PAGE = 50;
const MAX = 100; // the API serves the top 100
const PODIUM = ["text-gold", "text-slate-300", "text-amber-600"];

function score(e: LeaderboardEntry, period: LeaderboardPeriod) {
  return period === "streak" ? e.streak : e.rating;
}

function Row({ e, period, tie }: { e: LeaderboardEntry; period: LeaderboardPeriod; tie: boolean }) {
  return (
    <li className={cn("flex min-h-14 items-center gap-3 px-3 py-2", e.isCurrentUser && "bg-ice/10")} aria-current={e.isCurrentUser ? "true" : undefined}>
      <span className={cn("w-8 shrink-0 text-center text-base font-bold tabular-nums", e.rank <= 3 ? PODIUM[e.rank - 1] : "text-text-muted")}>
        {num(e.rank)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 truncate text-sm font-semibold">
          <Link href={`/play/player/${encodeURIComponent(e.username)}`} className="truncate hover:underline">
            <bdi>{e.username}</bdi>
          </Link>
          {e.isCurrentUser && <span className="rounded-full border border-ice/50 px-2 text-[10px] text-ice">{t.you}</span>}
          {tie && <span className="rounded-full border border-border px-2 text-[10px] text-text-muted">{t.tie}</span>}
        </p>
        <p className="truncate text-[11px] text-text-muted">
          {t.level(e.level)} • {t.record(e.wins, e.losses, e.draws)} • {t.winRate(e.winRate)}
        </p>
      </div>
      <span className="flex shrink-0 flex-col items-end">
        <span className="text-sm font-bold tabular-nums">
          <bdi>{num(score(e, period))}</bdi>
        </span>
        {period !== "streak" && e.streak > 0 && (
          <span className="flex items-center gap-0.5 text-[10px] text-gold">
            <Flame className="size-3" aria-hidden /> {num(e.streak)}
          </span>
        )}
      </span>
      {e.isCurrentUser && e.lastFightId && (
        <Link
          href={`/play/battle/result/${e.lastFightId}`}
          aria-label={t.watch}
          className="grid size-11 place-items-center rounded-lg hover:bg-surface-elevated"
        >
          <PlayCircle className="size-5 text-ice" aria-hidden />
        </Link>
      )}
    </li>
  );
}

/** Handoff 26: global, weekly and streak boards with your own place, even outside the list. */
export default function PlayLeaderboard() {
  const [period, setPeriod] = React.useState<LeaderboardPeriod>("global");
  const [limit, setLimit] = React.useState(PAGE);
  const [entries, setEntries] = React.useState<LeaderboardEntry[] | null>(null);
  const [me, setMe] = React.useState<LeaderboardEntry | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const [reload, setReload] = React.useState(0);
  const [board, setBoard] = React.useState<RankBoardKey | null>(null);

  React.useEffect(() => {
    let live = true;
    Promise.all([
      getLeaderboard(period, limit),
      getLeaderboardMe(period).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))),
    ]).then(
      ([b, m]) => {
        if (!live) return;
        // isCurrentUser can be missing on a cached board; match the caller's own row by name too.
        const mine = m && m.rank > 0 ? m.username : null;
        setEntries(b.entries.map((e) => (mine && e.username === mine ? { ...e, isCurrentUser: true } : e)));
        setHasMore(!!b.nextCursor && limit < MAX);
        setMe(m && m.rank > 0 ? m : null);
        setFailed(false);
      },
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [period, limit, reload]);

  const pick = (p: LeaderboardPeriod) => {
    setBoard(null);
    if (p === period) return;
    setEntries(null);
    setLimit(PAGE);
    setPeriod(p);
  };

  const inList = !!entries?.some((e) => e.isCurrentUser);
  const top = entries?.slice(0, 3) ?? [];

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.back} title={t.title} sub={t.sub} />

      <div role="tablist" aria-label={t.title} className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
        {PERIODS.map(({ key, icon: Icon }) => (
          <button
            key={key}
            role="tab"
            type="button"
            aria-selected={!board && period === key}
            onClick={() => pick(key)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-1 rounded-lg px-1 text-xs font-semibold",
              !board && period === key ? "bg-gold text-on-gold" : "text-text-muted hover:text-text-primary"
            )}
          >
            <Icon className="size-4" aria-hidden /> {t.periods[key]}
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-[11px] font-semibold text-text-muted">{t.moreBoards}</p>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {BOARDS.map((b) => (
            <button
              key={b}
              type="button"
              aria-pressed={board === b}
              onClick={() => setBoard(b)}
              className={cn(
                "min-h-11 shrink-0 rounded-full border px-3 text-xs font-semibold",
                board === b ? "border-gold bg-gold/15 text-gold" : "border-border text-text-muted hover:text-text-primary"
              )}
            >
              {t.boards[b]}
            </button>
          ))}
        </div>
      </div>

      {board ? (
        <RankBoard board={board} />
      ) : (
        <>
          <p className="text-xs text-text-muted">{t.periodNote[period]}</p>

          {failed ? (
            <ErrorState
              onRetry={() => {
                setFailed(false);
                setReload((n) => n + 1);
              }}
            />
          ) : !entries ? (
            <LoadingState rows={6} />
          ) : entries.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
              <Trophy className="size-8 text-text-muted" aria-hidden />
              <p className="font-semibold">{t.empty}</p>
              <p className="text-sm text-text-muted">{t.emptySub}</p>
            </div>
          ) : (
            <>
              {/* Podium */}
              {top.length === 3 && (
                <ol className="grid grid-cols-3 items-end gap-2" aria-label="۳ نفر اول">
                  {[top[1], top[0], top[2]].map((e) => (
                    <li
                      key={e.username}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-xl border bg-surface p-2 text-center",
                        e.rank === 1 ? "border-gold/60 pb-5 pt-3" : "border-border",
                        e.isCurrentUser && "ring-2 ring-ice/60"
                      )}
                    >
                      {e.rank === 1 && <Crown className="size-5 text-gold" aria-hidden />}
                      <Art src={e.rank === 1 ? "portraits/stern" : e.rank === 2 ? "portraits/smile" : "portraits/curious"} size={e.rank === 1 ? 64 : 48} />
                      <span className={cn("text-lg font-black", PODIUM[e.rank - 1])}>{num(e.rank)}</span>
                      <bdi className="w-full truncate text-xs font-semibold">{e.username}</bdi>
                      <span className="text-[11px] tabular-nums text-text-muted">{num(score(e, period))}</span>
                    </li>
                  ))}
                </ol>
              )}

              <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                {entries.map((e, i) => {
                  const s = score(e, period);
                  const tie = (i > 0 && score(entries[i - 1], period) === s) || (i + 1 < entries.length && score(entries[i + 1], period) === s);
                  return <Row key={`${e.rank}-${e.username}`} e={e} period={period} tie={tie} />;
                })}
              </ol>

              {hasMore && (
                <Button variant="secondary" className="h-11" onClick={() => setLimit(MAX)}>
                  {t.more}
                </Button>
              )}

              {/* My place when outside the list */}
              {!inList && (
                <section aria-label={t.yourPlace} className="sticky bottom-24 rounded-xl border border-ice/50 bg-surface-elevated/95 backdrop-blur lg:bottom-4">
                  {me ? (
                    <>
                      <p className="px-3 pt-2 text-[11px] text-text-muted">{t.outside}</p>
                      <ol>
                        <Row e={{ ...me, isCurrentUser: true }} period={period} tie={false} />
                      </ol>
                    </>
                  ) : (
                    <p className="p-3 text-sm text-text-muted">{t.notRanked}</p>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
