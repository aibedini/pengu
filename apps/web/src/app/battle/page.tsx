"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarX2, Check, Lock, Radar, Swords, TriangleAlert } from "lucide-react";

import { ApiError, getBattleToday } from "@/lib/api";
import type { BattleTodayResponse } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Countdown } from "@/components/game/countdown";
import { CashCoin } from "@/components/game/cash-coin";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { FightResult } from "@/components/game/fight-result";
import { LoadingState } from "@/components/game/loading-state";

const formPill: Record<"W" | "L" | "D", string> = {
  W: "border-success/40 bg-success/10 text-success",
  L: "border-combat/40 bg-combat/10 text-combat",
  D: "border-border-strong bg-surface-elevated text-text-muted",
};

export default function BattlePage() {
  const router = useRouter();
  const [data, setData] = React.useState<BattleTodayResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getBattleToday());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "NETWORK", "Could not reach the arena.")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  React.useEffect(() => {
    if (error?.status === 401) router.replace("/dev-login");
  }, [error, router]);

  if (loading && !data) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={3} />
      </main>
    );
  }

  // Fight engine may not be built yet — graceful empty state, not a crash
  if (error?.status === 404) {
    return (
      <main className="flex flex-1 flex-col justify-center gap-6 px-4 py-6">
        <EmptyState
          icon={CalendarX2}
          title="No fight scheduled yet"
          description="The arena opens when the clock hits midnight."
        />
        <Card className="p-4">
          <Countdown label="Next fight window" />
        </Card>
      </main>
    );
  }

  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={refetch} />
      </main>
    );
  }

  if (!data) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  const intel = data.opponentIntel;

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">BATTLE</h1>
        <Badge
          variant={
            data.phase === "SETTLED"
              ? "success"
              : data.phase === "FIGHTING"
                ? "combat"
                : data.phase === "LOCKED"
                  ? "gold"
                  : "ice"
          }
        >
          {data.phase}
        </Badge>
      </header>

      {/* PREP */}
      {data.phase === "PREP" && (
        <>
          <Card className="p-4">
            <Countdown label="Fight begins at 00:00" />
          </Card>

          <Card className="flex items-center gap-3 p-4">
            {data.eligible ? (
              <>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-success/40 bg-success/10 text-success">
                  <Check className="size-4" strokeWidth={2} />
                </span>
                <p className="flex-1 text-sm text-text-muted">
                  You&apos;re in —{" "}
                  <span className="font-semibold tabular-nums text-cash-coin">
                    {data.stakeCoins} Cash Coins
                  </span>{" "}
                  will be locked at 23:55.
                </p>
              </>
            ) : (
              <>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
                  <TriangleAlert className="size-4" strokeWidth={1.5} />
                </span>
                <p className="flex-1 text-sm text-text-muted">
                  Need{" "}
                  <span className="font-semibold tabular-nums text-cash-coin">
                    {data.stakeCoins} Cash Coins
                  </span>{" "}
                  by lock time to fight tonight.
                </p>
              </>
            )}
          </Card>

          <Card className="flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                Tonight&apos;s stake
              </p>
              <CashCoin amount={data.stakeCoins} size="lg" className="mt-1" />
            </div>
            <Badge variant={data.loadoutLocked ? "gold" : "outline"}>
              {data.loadoutLocked ? <Lock /> : null}
              {data.loadoutLocked ? "Loadout locked" : "Loadout open"}
            </Badge>
          </Card>

          {intel && (
            <Card className="flex flex-col gap-3 p-4">
              <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
                <Radar className="size-3.5" /> Opponent intel
              </p>
              <div className="flex items-center justify-between">
                <span className="text-xs text-text-muted">Rating band</span>
                <span className="font-display text-sm font-semibold">{intel.combatRatingBand}</span>
              </div>
              {intel.commonTactics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {intel.commonTactics.map((tactic) => (
                    <Badge key={tactic} variant="ice">
                      {tactic}
                    </Badge>
                  ))}
                </div>
              )}
              {intel.recentForm.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="mr-1 text-xs text-text-muted">Form</span>
                  {intel.recentForm.map((r, i) => (
                    <span
                      key={i}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full border font-display text-[11px] font-semibold",
                        formPill[r]
                      )}
                    >
                      {r}
                    </span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Button asChild size="lg">
            <Link href="/penguin">
              Prepare penguin <ArrowRight />
            </Link>
          </Button>
        </>
      )}

      {/* LOCKED */}
      {data.phase === "LOCKED" && (
        <>
          <Card className="flex items-center gap-3 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
              <Lock className="size-4" strokeWidth={1.5} />
            </span>
            <p className="flex-1 text-sm text-text-muted">
              Loadout locked.{" "}
              <CashCoin amount={data.stakeCoins} size="sm" /> on the line — no more
              changes tonight.
            </p>
          </Card>
          <Card className="p-4">
            <Countdown label="Fight begins in" />
          </Card>
        </>
      )}

      {/* FIGHTING */}
      {data.phase === "FIGHTING" && (
        <Card className="flex flex-col items-center gap-4 p-8 text-center">
          <span className="flex size-14 items-center justify-center rounded-full border border-combat/40 bg-combat/10 text-combat animate-glow-pulse">
            <Swords className="size-6" strokeWidth={1.5} />
          </span>
          <p className="font-display text-lg font-semibold tracking-tight">
            Fights are being simulated
          </p>
          <p className="max-w-[30ch] text-sm text-text-muted">
            The house is running tonight&apos;s bracket. Results land shortly after
            midnight.
          </p>
        </Card>
      )}

      {/* SETTLED */}
      {data.phase === "SETTLED" && (
        <>
          {data.latestFight ? (
            <>
              <FightResult fight={data.latestFight} />
              <Button asChild size="lg">
                <Link href={`/battle/result/${data.latestFight.id}`}>
                  Watch the replay <ArrowRight />
                </Link>
              </Button>
            </>
          ) : (
            <EmptyState
              title="No fight on record"
              description="Tonight's bracket didn't include your penguin."
            />
          )}
          <Card className="p-4">
            <Countdown label="Next fight in" />
          </Card>
        </>
      )}

      {/* A dev fight can target a future unused night while the real-time
          arena remains in PREP/LOCKED. Keep the caller's latest result
          visible regardless of the current clock phase. */}
      {data.phase !== "SETTLED" && data.latestFight && (
        <section className="flex flex-col gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
            Latest result
          </p>
          <FightResult fight={data.latestFight} />
          <Button asChild size="lg">
            <Link href={`/battle/result/${data.latestFight.id}`}>
              Watch the replay <ArrowRight />
            </Link>
          </Button>
        </section>
      )}
    </main>
  );
}
