"use client";

import * as React from "react";
import Link from "next/link";
import {
  Award,
  ChevronLeft,
  Clapperboard,
  Flag,
  ListChecks,
  Lock,
  Radar,
  Shirt,
  Swords,
  TriangleAlert,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { ApiError, getBattleToday, getFightBuild } from "@/lib/api";
import type { BattlePhase, BattleTodayResponse, FightBuildState } from "@/lib/types";
import { battleText as t, cardName, duration, faDigitsOf, finisherName, itemName, num, playText } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { FightResult } from "@/components/game/fight-result";
import { Art } from "@/components/play/art";
import { useNow } from "@/components/play/safehouse-lib";
import { useShell } from "@/components/play/shell-data";

const STEPS: BattlePhase[] = ["PREP", "PLANNING", "LOCKED", "FIGHTING", "SETTLED"];
const FORM: Record<"W" | "L" | "D", { txt: string; cls: string }> = {
  W: { txt: "✓", cls: "border-success/50 bg-success/10 text-success" },
  L: { txt: "✗", cls: "border-combat/50 bg-combat/10 text-combat" },
  D: { txt: "=", cls: "border-border-strong text-text-muted" },
};

/** The Battle tab: tonight's step, the server clock, your plan, the opponent and the result. */
export default function BattleHub() {
  const shell = useShell();
  const [data, setData] = React.useState<BattleTodayResponse | null>(null);
  const [build, setBuild] = React.useState<FightBuildState | null>(null);
  const [at, setAt] = React.useState(0);
  const [error, setError] = React.useState<ApiError | null>(null);
  const now = useNow();

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const [d, b] = await Promise.allSettled([getBattleToday(), getFightBuild()]);
      if (d.status === "rejected") throw d.reason;
      setData(d.value);
      setAt(Date.now());
      setBuild(b.status === "fulfilled" ? b.value : null);
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(0, "NETWORK"));
    }
  }, []);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  // Reload when the server countdown for this step runs out.
  const endsAt = data ? at + data.countdownSeconds * 1000 : null;
  React.useEffect(() => {
    if (!endsAt) return;
    const id = setTimeout(() => load(), Math.max(2000, endsAt - Date.now() + 2000));
    return () => clearTimeout(id);
  }, [endsAt, load]);

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error.status === 404 ? t.noArena : error.message || t.loadFailed} onRetry={load} />
      </div>
    );
  }
  if (!data) return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  const step = STEPS.indexOf(data.phase);
  const left = endsAt ? Math.max(0, (endsAt - now) / 1000) : 0;
  const intel = data.opponentIntel;
  const editable = data.phase === "PREP" || data.phase === "PLANNING";
  const fake = shell.home?.fakeMoneyMode;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-start gap-3">
        <Swords className="mt-1 size-7 shrink-0 text-combat" aria-hidden />
        <div>
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="text-xs text-text-muted">{t.sub}</p>
        </div>
      </header>

      {/* Tonight: steps and the clock */}
      <section
        className="flex flex-col gap-4 overflow-hidden rounded-2xl border border-combat/30 p-4"
        style={{ background: "radial-gradient(ellipse at 80% 0%, #3a2230 0%, #172332 60%)" }}
        aria-live="polite"
      >
        <ol className="grid grid-cols-5 gap-1" aria-label={t.title}>
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-col items-center gap-1 text-center" aria-current={i === step ? "step" : undefined}>
              <span
                className={cn(
                  "h-1.5 w-full rounded-full",
                  i < step ? "bg-ice/60" : i === step ? "bg-gold" : "bg-background/70"
                )}
              />
              <span className={cn("text-[10px] leading-tight", i === step ? "font-bold text-gold" : "text-text-muted")}>
                {t.steps[s]}
              </span>
              {t.stepTimes[s] && <span className="text-[9px] text-text-muted tabular-nums">{t.stepTimes[s]}</span>}
            </li>
          ))}
        </ol>
        {data.phase !== "FIGHTING" ? (
          <div className="flex items-end justify-between gap-2">
            <span className="text-xs text-text-muted">{t.left[data.phase]}</span>
            <bdi className="text-2xl font-bold tabular-nums text-text-primary">{duration(left)}</bdi>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-sm">
            <Swords className="size-5 animate-pulse text-combat" aria-hidden /> {t.fighting}
          </p>
        )}
        <div className="flex items-center gap-3 rounded-xl bg-background/50 p-3">
          <Art src="resources/coin" size={28} />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-xs text-text-muted">
              {t.stake}
              {fake && <span className="rounded bg-gold px-1 text-[9px] font-bold text-on-gold">{playText.testMoney}</span>}
            </p>
            <p className="text-lg font-bold tabular-nums text-gold">{num(data.stakeCoins)}</p>
          </div>
          {data.phase === "PREP" && (
            <p className={cn("max-w-[55%] text-xs", data.eligible ? "text-success" : "text-gold")}>
              {!data.eligible && <TriangleAlert className="me-1 inline size-3.5" aria-hidden />}
              {data.eligible ? t.eligible : t.notEligible}
            </p>
          )}
        </div>
      </section>

      {/* Plan */}
      {build && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">{t.yourPlan}</h2>
            {build.locked ? (
              <span className="flex items-center gap-1 text-xs text-gold">
                <Lock className="size-3.5" aria-hidden /> {t.lockedNote}
              </span>
            ) : build.saved ? (
              <span className="text-xs text-success">{t.planSaved}</span>
            ) : null}
          </div>
          <ol className="grid grid-cols-4 gap-2">
            {build.build.plan.map((c, i) => (
              <li key={i} className="flex flex-col items-center gap-1 rounded-xl border border-border bg-background/50 p-2">
                <span className="text-[10px] text-text-muted">{num(i + 1)}</span>
                <span className="text-sm font-bold">{cardName[c] ?? c}</span>
              </li>
            ))}
            <li className="flex flex-col items-center gap-1 rounded-xl border border-gold/40 bg-gold/10 p-2 text-center">
              <Zap className="size-3.5 text-gold" aria-label={t.finisher} />
              <span className="text-[11px] font-semibold leading-tight">
                {finisherName[build.build.finisher] ?? build.build.finisher}
              </span>
            </li>
          </ol>
          {!build.saved && !build.locked && <p className="text-xs text-gold">{t.planDraft}</p>}
          {editable && (
            <Button asChild variant="gold" size="lg">
              <Link href="/play/battle/plan">{data.phase === "PLANNING" ? t.seeOpponent : t.editPlan}</Link>
            </Button>
          )}
        </section>
      )}

      {/* Opponent */}
      {intel && (
        <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Radar className="size-4 text-ice" aria-hidden /> {t.intel}
          </h2>
          <p className="flex justify-between text-xs">
            <span className="text-text-muted">{t.band}</span>
            <bdi className="font-semibold">{faDigitsOf(intel.combatRatingBand)}</bdi>
          </p>
          {intel.commonTactics.length > 0 && (
            <p className="flex flex-wrap gap-1.5">
              {intel.commonTactics.map((x) => (
                <span key={x} className="rounded-full bg-ice/10 px-2 py-0.5 text-[11px] text-ice">
                  {itemName(x)}
                </span>
              ))}
            </p>
          )}
          {intel.recentForm.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs">
              <span className="me-1 text-text-muted">{t.form}</span>
              {intel.recentForm.map((r, i) => (
                <span key={i} className={cn("flex size-6 items-center justify-center rounded-full border text-[11px] font-bold", FORM[r].cls)}>
                  {FORM[r].txt}
                </span>
              ))}
            </p>
          )}
        </section>
      )}

      {/* Result */}
      {data.latestFight ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t.lastResult}</h2>
          <FightResult fight={data.latestFight} />
          <Button asChild variant="secondary" className="min-h-11">
            <Link href={`/play/battle/result/${data.latestFight.id}`}>
              <Clapperboard aria-hidden /> {t.watch}
            </Link>
          </Button>
        </section>
      ) : (
        data.phase === "SETTLED" && <p className="text-sm text-text-muted">{t.noFight}</p>
      )}

      {/* Everything else about fighting */}
      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t.more}</h2>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Tile href="/play/street" icon={Swords} title={t.street} about={t.streetAbout} />
          <Tile href="/play/season" icon={Award} title={t.season} about={t.seasonAbout} />
          <Tile href="/play/war" icon={Flag} title={t.war} about={t.warAbout} />
          <Tile href="/play/missions" icon={ListChecks} title={t.missions} about={t.missionsAbout} />
          <Tile href="/play/penguin" icon={Shirt} title={t.penguin} about={t.penguinAbout} />
        </ul>
      </section>
      <p className="text-[11px] text-text-muted">{t.practice}</p>
    </div>
  );
}

function Tile({ href, icon: Icon, title, about }: { href: string; icon: LucideIcon; title: string; about: string }) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-16 items-center gap-2 rounded-xl border border-border bg-surface p-3 hover:border-border-strong"
      >
        <Icon className="size-5 shrink-0 text-ice" aria-hidden />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-sm font-semibold">{title}</span>
          <span className="truncate text-[11px] text-text-muted">{about}</span>
        </span>
        <ChevronLeft className="size-4 shrink-0 text-text-muted" aria-hidden />
      </Link>
    </li>
  );
}
