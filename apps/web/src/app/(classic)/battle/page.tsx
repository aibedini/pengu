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
import { faDigitsOf, itemName, num } from "@/lib/fa";

const phaseName = { PREP: "آماده شو", PLANNING: "شب نقشه‌کشی", LOCKED: "قفل شد", FIGHTING: "در حال دعوا", SETTLED: "تموم شد" } as const;
const formText: Record<string, string> = { W: "✓", L: "✗", D: "=" };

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
          : new ApiError(0, "NETWORK")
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
          title="هنوز دعوایی برنامه‌ریزی نشده"
          description="ساعت که بشه دوازده شب، دعوا شروع می‌شه."
        />
        <Card className="p-4">
          <Countdown label="تا دعوای بعدی" />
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
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-bold tracking-tighter">دعوا</h1>
        <div className="flex gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href="/street">دعوای کوچه</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/season">لیگ</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/missions">مأموریت</Link>
          </Button>
        </div>
        <Badge
          variant={
            data.phase === "SETTLED"
              ? "success"
              : data.phase === "FIGHTING" || data.phase === "PLANNING"
                ? "combat"
                : data.phase === "LOCKED"
                  ? "gold"
                  : "ice"
          }
        >
          {phaseName[data.phase]}
        </Badge>
      </header>

      {/* PLANNING: opponents are known, plans still editable */}
      {data.phase === "PLANNING" && (
        <>
          <Card className="flex flex-col gap-2 p-4">
            <p className="font-display text-lg font-semibold">حریف امشبت معلوم شد</p>
            <p className="text-sm text-text-muted">
              تا ساعت ۲۳:۵۵ وقت داری حریفت رو ببینی و نقشه‌ات رو عوض کنی. بعدش همه‌چیز قفل می‌شه.
            </p>
          </Card>
          <Button asChild size="lg">
            <Link href="/battle/plan">
              حریفت رو ببین و نقشه بچین <ArrowRight />
            </Link>
          </Button>
        </>
      )}

      {/* PREP */}
      {data.phase === "PREP" && (
        <>
          <Card className="p-4">
            <Countdown label="دعوا ساعت ۰۰:۰۰ شروع می‌شه" />
          </Card>

          <Card className="flex items-center gap-3 p-4">
            {data.eligible ? (
              <>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-success/40 bg-success/10 text-success">
                  <Check className="size-4" strokeWidth={2} />
                </span>
                <p className="flex-1 text-sm text-text-muted">
                  امشب هستی.{" "}
                  <span className="font-semibold tabular-nums text-cash-coin">
                    {num(data.stakeCoins)} سکه
                  </span>{" "}
                  ساعت ۲۳:۵۵ کنار گذاشته می‌شه.
                </p>
              </>
            ) : (
              <>
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
                  <TriangleAlert className="size-4" strokeWidth={1.5} />
                </span>
                <p className="flex-1 text-sm text-text-muted">
                  برای دعوای امشب، تا ساعت ۲۳:۵۵ باید{" "}
                  <span className="font-semibold tabular-nums text-cash-coin">
                    {num(data.stakeCoins)} سکه
                  </span>{" "}
                  داشته باشی.
                </p>
              </>
            )}
          </Card>

          <Card className="flex items-center justify-between p-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                سکه‌ی امشب
              </p>
              <CashCoin amount={data.stakeCoins} size="lg" className="mt-1" />
            </div>
            <Badge variant={data.loadoutLocked ? "gold" : "outline"}>
              {data.loadoutLocked ? <Lock /> : null}
              {data.loadoutLocked ? "وسایل قفل شد" : "هنوز می‌تونی وسایل رو عوض کنی"}
            </Badge>
          </Card>

          {intel && (
            <Card className="flex flex-col gap-3 p-4">
              <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
                <Radar className="size-3.5" /> خبر از حریف
              </p>
              <div className="flex items-center justify-between">
                <span className="text-xs text-text-muted">حدود قدرتش</span>
                <span className="font-display text-sm font-semibold">{faDigitsOf(intel.combatRatingBand)}</span>
              </div>
              {intel.commonTactics.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {intel.commonTactics.map((tactic) => (
                    <Badge key={tactic} variant="ice">
                      {itemName(tactic)}
                    </Badge>
                  ))}
                </div>
              )}
              {intel.recentForm.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="me-1 text-xs text-text-muted">دعواهای اخیرش</span>
                  {intel.recentForm.map((r, i) => (
                    <span
                      key={i}
                      className={cn(
                        "flex size-6 items-center justify-center rounded-full border font-display text-[11px] font-semibold",
                        formPill[r]
                      )}
                    >
                      {formText[r]}
                    </span>
                  ))}
                </div>
              )}
            </Card>
          )}

          <Button asChild size="lg">
            <Link href="/battle/plan">
              نقشه‌ی دعوات رو بچین <ArrowRight />
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/penguin">ظاهر پنگوئنت</Link>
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
              وسایل قفل شد.{" "}
              <CashCoin amount={data.stakeCoins} size="sm" /> سکه وسطه و امشب دیگه چیزی
              عوض نمی‌شه.
            </p>
          </Card>
          <Card className="p-4">
            <Countdown label="تا شروع دعوا" />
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
            دعواها دارن انجام می‌شن
          </p>
          <p className="max-w-[30ch] text-sm text-text-muted">
            دعواهای امشب داره انجام می‌شه. یه کم بعد از نصفه‌شب نتیجه‌ها میاد.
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
                  فیلم دعوا رو ببین <ArrowRight />
                </Link>
              </Button>
            </>
          ) : (
            <EmptyState
              title="دعوایی برات ثبت نشده"
              description="پنگوئنت امشب تو دعواها نبود."
            />
          )}
          <Card className="p-4">
            <Countdown label="تا دعوای بعدی" />
          </Card>
        </>
      )}

      {/* A dev fight can target a future unused night while the real-time
          arena remains in PREP/LOCKED. Keep the caller's latest result
          visible regardless of the current clock phase. */}
      {data.phase !== "SETTLED" && data.latestFight && (
        <section className="flex flex-col gap-3">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
            آخرین نتیجه
          </p>
          <FightResult fight={data.latestFight} />
          <Button asChild size="lg">
            <Link href={`/battle/result/${data.latestFight.id}`}>
              فیلم دعوا رو ببین <ArrowRight />
            </Link>
          </Button>
        </section>
      )}
    </main>
  );
}
