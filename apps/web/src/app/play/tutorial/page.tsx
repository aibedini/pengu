"use client";

import * as React from "react";
import Link from "next/link";
import { Shield, Shuffle, Swords, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getTutorial, tutorialFight } from "@/lib/api";
import type { FightCard, TutorialFight, TutorialState } from "@/lib/types";
import { cardName, planText, tutorialText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { ReplayPlayer } from "@/components/game/replay-player";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const CARDS: FightCard[] = ["RUSH", "GUARD", "FEINT"];
const ICON: Record<string, LucideIcon> = { RUSH: Swords, GUARD: Shield, FEINT: Shuffle };

export default function TutorialPage() {
  const { refresh } = useShell();
  const [state, setState] = React.useState<TutorialState | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [plan, setPlan] = React.useState<(FightCard | null)[]>([null, null, null]);
  const [busy, setBusy] = React.useState(false);
  const [fight, setFight] = React.useState<TutorialFight | null>(null);

  const load = React.useCallback(
    () => getTutorial().then(setState, (e) => setError(e instanceof ApiError ? e.message : t.failed)),
    []
  );
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !state) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!state) return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  const ready = plan.every(Boolean);
  const go = async () => {
    if (!ready) return toast.error(t.pickAll);
    setBusy(true);
    try {
      const f = await tutorialFight(plan as FightCard[]);
      setFight(f);
      if (f.rewardFish > 0) refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play" back={t.nextHome} title={t.title} sub={t.sub} />

      {/* Nonno talks */}
      <section className="flex gap-3 rounded-2xl border border-border bg-surface p-3">
        <Art src="portraits/smile" size={72} className="shrink-0 self-start" />
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-bold">{t.nonno}</p>
          {state.done && !fight && <p className="text-text-muted">{t.doneAlready}</p>}
          <p>{t.hello}</p>
          <p>{t.rule}</p>
          <p className="font-semibold text-ice">{t.triangle}</p>
        </div>
      </section>

      {!fight ? (
        <>
          <section aria-label={t.secret} className="flex flex-col gap-2">
            <p className="text-sm">{t.secret}:</p>
            <ol className="grid grid-cols-3 gap-2">
              {state.nonnoPlan.map((c, i) => {
                const Icon = ICON[c] ?? Swords;
                return (
                  <li key={i} className="flex flex-col items-center gap-1 rounded-xl border border-combat/40 bg-combat/10 p-2 text-center">
                    <span className="text-[11px] text-text-muted">{t.phase[i]}</span>
                    <Icon className="size-5 text-combat" aria-hidden />
                    <span className="text-sm font-semibold">{cardName[c]}</span>
                  </li>
                );
              })}
            </ol>
          </section>

          <section aria-label={t.yourTurn} className="flex flex-col gap-2">
            <p className="text-sm">{t.yourTurn}</p>
            {plan.map((picked, i) => (
              <div key={i} className="flex flex-col gap-1">
                <span className="text-xs text-text-muted">{t.phase[i]}</span>
                <div role="radiogroup" aria-label={t.phase[i]} className="grid grid-cols-3 gap-2">
                  {CARDS.map((c) => {
                    const Icon = ICON[c];
                    const on = picked === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setPlan((p) => p.map((x, j) => (j === i ? c : x)))}
                        className={cn(
                          "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border px-1 text-sm",
                          on ? "border-gold bg-gold/15 font-semibold" : "border-border bg-surface hover:border-border-strong"
                        )}
                      >
                        <Icon className={cn("size-4", on ? "text-gold" : "text-text-muted")} aria-hidden />
                        {cardName[c]}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <p className="text-xs text-text-muted">{planText.cardHint[plan.find(Boolean) ?? "RUSH"]}</p>
          </section>

          <Button variant="gold" size="lg" className="min-h-12" disabled={busy} onClick={go}>
            <Swords aria-hidden /> {busy ? t.fighting : t.go}
          </Button>
        </>
      ) : (
        <section className="flex flex-col gap-3">
          <ReplayPlayer
            events={fight.events}
            result={fight.result}
            art={{
              player: <Art src={"characters/associate"} size={88} />,
              opponent: <Art src="portraits/smile" size={88} />,
            }}
          />
          <div
            className={cn(
              "rounded-2xl border p-3 text-sm",
              fight.result === "WIN" ? "border-gold/50 bg-gold/10" : "border-border bg-surface"
            )}
          >
            <p className="text-base font-bold">{fight.result === "WIN" ? t.win : t.lose}</p>
            <p className="mt-1">{fight.result === "WIN" ? t.winLine : t.loseLine(fight.phasesWon)}</p>
            {fight.rewardFish > 0 && <p className="mt-2 font-semibold text-gold">{t.gift(fight.rewardFish, fight.rewardXp)}</p>}
          </div>
          {fight.result === "WIN" ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-semibold">{t.next}</p>
              <Button asChild variant="gold" className="min-h-11">
                <Link href="/play/street">{t.nextStreet}</Link>
              </Button>
              <Button asChild variant="secondary" className="min-h-11">
                <Link href="/play">{t.nextHome}</Link>
              </Button>
            </div>
          ) : (
            <Button variant="gold" className="min-h-11" onClick={() => setFight(null)}>
              {t.again}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
