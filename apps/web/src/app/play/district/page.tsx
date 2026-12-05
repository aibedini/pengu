"use client";

import * as React from "react";
import { Factory, Medal, TrendingUp } from "lucide-react";
import { toast } from "sonner";

import { ApiError, donateToWorks, getDistrictWorks } from "@/lib/api";
import type { DistrictWorks } from "@/lib/types";
import { districtName, goodName, num, short, workshopText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { goodArt } from "@/components/play/hud";
import { useShell } from "@/components/play/shell-data";

const AMOUNTS = [100, 500, 2000];

/** Handoff page 06: the district workshop. Fish in, +5% district good per level for everyone. */
export default function WorkshopPage() {
  const shell = useShell();
  const [works, setWorks] = React.useState<DistrictWorks | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<number | null>(null);
  const [allDonors, setAllDonors] = React.useState(false);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      setWorks(await getDistrictWorks());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.failed);
    }
  }, []);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  const fish = shell.hideout?.goods.find((g) => g.key === "fish")?.amount ?? null;

  async function give(amount: number) {
    if (pending !== null) return;
    setPending(amount);
    try {
      const r = await donateToWorks(amount);
      setWorks(r.works);
      shell.refresh();
      if (r.leveledUp) {
        toast.success(t.levelUp(r.works.level), { description: t.levelUpNote(r.works.bonusPct, goodName[r.works.racket]) });
      } else {
        toast.success(t.thanks(num(amount)));
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/city" back="برگشت به شهر" title={t.title} sub={works ? districtName(works.districtName) : undefined} />
      {error && !works ? (
        <ErrorState message={error} onRetry={load} />
      ) : !works ? (
        <div className="h-64 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : (
        <>
          <section
            className="relative flex items-center gap-4 overflow-hidden rounded-2xl border border-border p-4"
            style={{ background: "radial-gradient(ellipse at 20% 50%, #33506d 0%, #172332 70%)" }}
          >
            <Art src="buildings/district_workshop" size={96} className="h-auto w-28 shrink-0 drop-shadow-lg" />
            <div className="flex min-w-0 flex-col gap-1">
              <p className="text-sm font-semibold">{t.level(works.level, works.maxLevel)}</p>
              <p className="flex items-center gap-1.5 text-lg font-bold text-success">
                <TrendingUp className="size-5" aria-hidden />
                <bdi>{t.bonusNow(works.bonusPct)}</bdi>
                <Art src={goodArt[works.racket]} size={20} />
              </p>
              {works.nextCost !== null && <p className="text-xs text-text-muted">{t.bonusNext(works.nextBonusPct)}</p>}
            </div>
          </section>
          <p className="text-sm text-text-muted">{t.about}</p>

          {works.nextCost === null ? (
            <p className="rounded-xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">{t.maxed}</p>
          ) : (
            <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4" aria-live="polite">
              <div
                className="h-3 overflow-hidden rounded-full bg-background"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={works.nextCost}
                aria-valuenow={works.progress}
                aria-valuetext={t.progress(num(works.progress), num(works.nextCost))}
              >
                <div
                  className="h-full rounded-full bg-gold"
                  style={{ inlineSize: `${Math.min(100, (works.progress / works.nextCost) * 100)}%` }}
                />
              </div>
              <div className="flex justify-between text-xs text-text-muted">
                <bdi>{t.progress(short(works.progress), short(works.nextCost))}</bdi>
                <bdi>{t.mine(short(works.myFish))}</bdi>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {AMOUNTS.map((a) => {
                  const poor = fish !== null && fish < a;
                  return (
                    <Button
                      key={a}
                      variant={a === AMOUNTS[1] ? "gold" : "secondary"}
                      className={cn("min-h-12 flex-col gap-0 py-1", poor && "opacity-60")}
                      disabled={pending !== null || poor}
                      aria-busy={pending === a}
                      onClick={() => give(a)}
                      title={poor ? t.notEnough : undefined}
                    >
                      <span className="flex items-center gap-1">
                        <Art src="resources/fish" size={16} />
                        <bdi className="tabular-nums">{pending === a ? "…" : num(a)}</bdi>
                      </span>
                      {poor && <span className="text-[10px] font-normal">{t.notEnough}</span>}
                    </Button>
                  );
                })}
              </div>
              <p className="text-[11px] text-text-muted">{t.onlyFish}</p>
            </section>
          )}

          <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Medal className="size-4 text-gold" aria-hidden /> {t.top}
            </h2>
            {works.topDonors.length === 0 ? (
              <p className="flex items-center gap-2 text-xs text-text-muted">
                <Factory className="size-4" aria-hidden /> {t.noTop}
              </p>
            ) : (
              <>
                <ol className="flex flex-col gap-1">
                  {works.topDonors.slice(0, allDonors ? 10 : 3).map((d, i) => (
                    <li key={d.username} className="flex min-h-9 items-center gap-3 rounded-lg bg-background/40 px-2 text-sm">
                      <span
                        className={cn(
                          "flex size-6 items-center justify-center rounded-full text-[11px] font-bold tabular-nums",
                          i === 0 ? "bg-gold text-on-gold" : "bg-surface-elevated"
                        )}
                      >
                        {num(i + 1)}
                      </span>
                      <bdi className="flex-1 truncate">{d.username}</bdi>
                      <span className="flex items-center gap-1 text-xs text-text-muted">
                        <Art src="resources/fish" size={14} />
                        <bdi className="tabular-nums">{short(d.fish)}</bdi>
                      </span>
                    </li>
                  ))}
                </ol>
                {works.topDonors.length > 3 && (
                  <Button variant="ghost" className="min-h-11" onClick={() => setAllDonors((v) => !v)} aria-expanded={allDonors}>
                    {allDonors ? t.showLess : t.showAll}
                  </Button>
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
