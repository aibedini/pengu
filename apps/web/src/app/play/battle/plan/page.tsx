"use client";

import * as React from "react";
import Link from "next/link";
import {
  Brain,
  Check,
  Dumbbell,
  FlaskConical,
  Lock,
  Minus,
  Plus,
  Shield,
  Shuffle,
  Swords,
  Wind,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { ApiError, getFightBuild, getPenguin, putFightBuild, runSandbox } from "@/lib/api";
import type { EquipmentSlot, FightBuild, FightBuildState, FightCard, PenguinResponse, SandboxResult } from "@/lib/types";
import { cardName, dummyName, finisherName, num, perkName, planText as t, statName, unlockText } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { OpponentPanel } from "@/components/game/opponent-panel";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

type StatKey = "power" | "guard" | "speed" | "tactics";
const STATS: { key: StatKey; icon: LucideIcon }[] = [
  { key: "power", icon: Dumbbell },
  { key: "guard", icon: Shield },
  { key: "speed", icon: Wind },
  { key: "tactics", icon: Brain },
];
const CARD_ICON: Record<string, LucideIcon> = { RUSH: Swords, GUARD: Shield, FEINT: Shuffle };
const SLOTS: EquipmentSlot[] = ["HEAD", "BODY", "GADGET", "TACTIC"];

const same = (a: FightBuild, b: FightBuild) => JSON.stringify(a) === JSON.stringify(b);

function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <h2 className="text-sm font-bold">{children}</h2>
      {aside && <span className="text-xs text-text-muted">{aside}</span>}
    </div>
  );
}

/** Tonight's fight plan in the Frozen Noir shell. Server owns rules, budget, unlocks and the lock. */
export default function PlayFightPlan() {
  const shell = useShell();
  const [state, setState] = React.useState<FightBuildState | null>(null);
  const [draft, setDraft] = React.useState<FightBuild | null>(null);
  const [penguin, setPenguin] = React.useState<PenguinResponse | null>(null);
  const [error, setError] = React.useState(false);
  const [busy, setBusy] = React.useState<"save" | "practice" | null>(null);
  const [trial, setTrial] = React.useState<SandboxResult | null>(null);

  const apply = React.useCallback((s: FightBuildState) => {
    setState(s);
    setDraft(structuredClone(s.build));
  }, []);

  const load = React.useCallback(() => {
    setError(false);
    getFightBuild().then(apply, () => setError(true));
    getPenguin().then(setPenguin, () => setPenguin(null));
  }, [apply]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={load} />
      </div>
    );
  }
  if (!state || !draft) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </div>
    );
  }

  const { rules, locked } = state;
  const feintStep = state.unlocks?.find((u) => u.key === "FEINT");
  const finisherStep = state.unlocks?.find((u) => u.key === "FINISHERS");
  const cardLocked = (c: string) => c === "FEINT" && !!feintStep && !feintStep.unlocked;
  const finisherLocked = (f: string) => f !== "OPPONENT_HP_BELOW_30" && !!finisherStep && !finisherStep.unlocked;
  const spent = draft.power + draft.guard + draft.speed + draft.tactics;
  const left = rules.budget - spent;
  const changed = !same(draft, state.build);
  const complete = left === 0 && draft.perks.length <= state.perkSlots;
  const disabled = locked || busy !== null;
  const rank = shell.progress?.rank.key ?? "associate";

  async function save() {
    if (!draft) return;
    setBusy("save");
    try {
      apply(await putFightBuild(draft));
      toast.success(t.savedToast);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(null);
    }
  }

  async function practice(dummy: string) {
    if (!draft) return;
    setBusy("practice");
    try {
      setTrial(await runSandbox(draft, dummy));
    } catch (err) {
      toast.error(err instanceof ApiError && err.status === 429 ? t.practiceDone : err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(null);
    }
  }

  const setStat = (key: StatKey, delta: number) => setDraft({ ...draft, [key]: draft[key] + delta });
  const setCard = (phase: number, card: FightCard) => {
    const plan = [...draft.plan] as FightBuild["plan"];
    plan[phase] = card;
    setDraft({ ...draft, plan });
  };
  const togglePerk = (perk: string) => {
    const has = draft.perks.includes(perk);
    if (!has && draft.perks.length >= state.perkSlots) {
      toast.error(t.perksFull(state.perkSlots));
      return;
    }
    setDraft({ ...draft, perks: has ? draft.perks.filter((p) => p !== perk) : [...draft.perks, perk] });
  };

  const equipped = (slot: EquipmentSlot) => penguin?.inventory.find((i) => i.equipped && i.slot === slot) ?? null;

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <BackHeader href="/play/battle" back={t.back} title={t.title} sub={t.sub} />

      {locked && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm">
          <Lock className="size-5 shrink-0 text-gold" aria-hidden />
          <span>{t.locked}</span>
        </div>
      )}

      {/* Hero: penguin + the four stats */}
      <section aria-label={t.title} className="overflow-hidden rounded-xl border border-border bg-surface">
        <div className="grid gap-3 p-3 sm:grid-cols-[minmax(0,10rem)_1fr]">
          <div className="relative hidden place-items-center rounded-lg bg-gradient-to-b from-surface-elevated to-background sm:grid">
            <Art src={`characters/${rank}`} size={150} className="drop-shadow-lg" />
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs text-text-muted">{t.fair(rules.budget)}</p>
            <p
              role="status"
              className={cn(
                "w-fit rounded-full border px-3 py-1 text-xs font-semibold",
                left === 0 ? "border-success/40 text-success" : left > 0 ? "border-ice/40 text-ice" : "border-combat/50 text-combat"
              )}
            >
              {left === 0 ? t.pointsAll : left > 0 ? t.pointsLeft(left) : t.pointsOver(-left)}
            </p>
            <ul className="flex flex-col divide-y divide-border">
              {STATS.map(({ key, icon: Icon }) => {
                const v = draft[key];
                return (
                  <li key={key} className="flex items-center gap-3 py-1.5">
                    <Icon className="size-5 shrink-0 text-ice" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold">{statName[key]}</p>
                      <p className="truncate text-[11px] text-text-muted">{t.statHint[key]}</p>
                    </div>
                    <button
                      type="button"
                      aria-label={t.less(statName[key])}
                      disabled={disabled || v <= rules.statMin}
                      onClick={() => setStat(key, -1)}
                      className="grid size-11 place-items-center rounded-lg border border-border bg-surface-elevated disabled:opacity-40"
                    >
                      <Minus className="size-4" aria-hidden />
                    </button>
                    <output className="w-8 text-center text-base font-bold tabular-nums" aria-live="polite">
                      {num(v)}
                    </output>
                    <button
                      type="button"
                      aria-label={t.more(statName[key])}
                      disabled={disabled || v >= rules.statMax || left <= 0}
                      onClick={() => setStat(key, 1)}
                      className="grid size-11 place-items-center rounded-lg border border-border bg-surface-elevated disabled:opacity-40"
                    >
                      <Plus className="size-4" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Cosmetic gear: four slots */}
        <div className="border-t border-border p-3">
          <SectionTitle aside={t.gearNote}>{t.gear}</SectionTitle>
          <div className="mt-2 grid grid-cols-4 gap-2">
            {SLOTS.map((slot) => {
              const item = equipped(slot);
              return (
                <Link
                  key={slot}
                  href="/play/penguin"
                  aria-label={`${t.slot[slot]}: ${item?.name ?? t.gearEmpty}. ${t.gearEdit}`}
                  className={cn(
                    "flex min-h-11 flex-col items-center gap-1 rounded-lg border p-2 text-center hover:border-border-strong",
                    item ? "border-border bg-surface-elevated" : "border-dashed border-border"
                  )}
                >
                  <Art src={`equipment/${slot.toLowerCase()}_${(item?.rarity ?? "COMMON").toLowerCase()}`} size={40} className={item ? "" : "opacity-30 grayscale"} />
                  <span className="text-[11px] text-text-muted">{t.slot[slot]}</span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <OpponentPanel />

      {/* Three cards, one per phase */}
      <section aria-labelledby="cards-h" className="flex flex-col gap-2">
        <SectionTitle>
          <span id="cards-h">{t.cards}</span>
        </SectionTitle>
        <p className="text-xs text-text-muted">{t.triangle}</p>
        {feintStep && !feintStep.unlocked && (
          <div className="flex items-center gap-2 rounded-xl border border-gold/30 bg-gold/5 p-3 text-xs">
            <Lock className="size-4 shrink-0 text-gold" aria-hidden />
            <span className="flex-1">{unlockText.FEINT.how(feintStep.target - feintStep.progress)}</span>
            <Button asChild size="md" variant="outline">
              <Link href="/play/street">دعوای کوچه</Link>
            </Button>
          </div>
        )}
        <ol className="flex flex-col gap-2">
          {t.phases.map((rounds, i) => (
            <li key={rounds} className="rounded-xl border border-border bg-surface p-3">
              <div className="mb-2 flex items-baseline justify-between">
                <span className="text-sm font-semibold">{t.phaseName[i]}</span>
                <span className="text-[11px] text-text-muted">{rounds}</span>
              </div>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={`${t.phaseName[i]}، ${rounds}`}>
                {rules.cards.map((c) => {
                  const Icon = CARD_ICON[c] ?? Swords;
                  const on = draft.plan[i] === c;
                  const lockedCard = cardLocked(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      disabled={disabled || lockedCard}
                      onClick={() => setCard(i, c)}
                      className={cn(
                        "flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-2 text-sm font-medium transition-colors disabled:opacity-40",
                        on ? "border-ice bg-ice/15 text-ice" : "border-border bg-surface-elevated"
                      )}
                    >
                      {lockedCard ? <Lock className="size-4" aria-hidden /> : <Icon className="size-4" aria-hidden />}
                      {cardName[c]}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-text-muted">{t.cardHint[draft.plan[i]]}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Finisher */}
      <section aria-labelledby="fin-h" className="flex flex-col gap-2">
        <SectionTitle aside={t.finisherSub}>
          <span id="fin-h">{t.finisher}</span>
        </SectionTitle>
        <div role="radiogroup" aria-labelledby="fin-h" className="flex flex-col gap-2">
          {rules.triggers.map((f) => {
            const on = draft.finisher === f;
            const lockedF = finisherLocked(f);
            return (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={on}
                disabled={disabled || lockedF}
                onClick={() => setDraft({ ...draft, finisher: f })}
                className={cn(
                  "flex min-h-11 items-center gap-2 rounded-lg border px-3 text-start text-sm transition-colors disabled:opacity-40",
                  on ? "border-ice bg-ice/15" : "border-border bg-surface"
                )}
              >
                {lockedF ? <Lock className="size-4 text-gold" aria-hidden /> : on ? <Check className="size-4 text-ice" aria-hidden /> : <span className="size-4" />}
                {finisherName[f] ?? f}
              </button>
            );
          })}
        </div>
        {finisherStep && !finisherStep.unlocked && (
          <p className="text-[11px] text-gold">{unlockText.FINISHERS.how(finisherStep.target - finisherStep.progress)}</p>
        )}
        <p className="text-[11px] text-text-muted">{t.finisherNote}</p>
      </section>

      {/* Perks */}
      <section aria-labelledby="perk-h" className="flex flex-col gap-2">
        <SectionTitle aside={t.perksCount(draft.perks.length, state.perkSlots)}>
          <span id="perk-h">{t.perks}</span>
        </SectionTitle>
        <div className="grid gap-2 sm:grid-cols-2">
          {rules.perks.map((p) => {
            const on = draft.perks.includes(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => togglePerk(p)}
                className={cn(
                  "flex min-h-11 items-start gap-2 rounded-xl border p-3 text-start transition-colors disabled:opacity-50",
                  on ? "border-ice bg-ice/10" : "border-border bg-surface"
                )}
              >
                {on ? <Check className="mt-0.5 size-4 shrink-0 text-ice" aria-hidden /> : <span className="size-4 shrink-0" />}
                <span>
                  <span className="block text-sm font-semibold">{perkName[p] ?? p}</span>
                  <span className="block text-[11px] text-text-muted">{t.perkHint[p]}</span>
                </span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-text-muted">{t.perksRule}</p>
      </section>

      {/* Practice: no coins */}
      <section aria-labelledby="prac-h" className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
        <div className="flex items-center gap-2">
          <FlaskConical className="size-5 text-ice" aria-hidden />
          <h2 id="prac-h" className="flex-1 text-sm font-bold">
            {t.practice}
          </h2>
          <span className="rounded-full border border-ice/40 px-2 py-0.5 text-[11px] text-ice">{t.practiceTag}</span>
        </div>
        <p className="text-xs text-text-muted">{t.practiceSub}</p>
        <div className="grid grid-cols-2 gap-2">
          {Object.keys(dummyName).map((d) => (
            <Button key={d} size="md" variant="secondary" className="h-11" disabled={busy !== null || !complete} onClick={() => practice(d)}>
              {dummyName[d]}
            </Button>
          ))}
        </div>
        {!complete && <p className="text-[11px] text-text-muted">{t.practiceNeedsPoints}</p>}
        <div aria-live="polite">
          {busy === "practice" && <p className="text-sm text-text-muted">…</p>}
          {trial && busy !== "practice" && (
            <p className="text-sm">
              {t.practiceResult(dummyName[trial.dummy] ?? trial.dummy, trial.runs, Math.round(trial.winRate * trial.runs))}{" "}
              <span className="text-xs text-text-muted">({t.practiceLeft(trial.runsLeft)})</span>
            </p>
          )}
        </div>
      </section>

      {/* Sticky action bar */}
      {!locked && (
        <div className={cn("rounded-xl border bg-surface-elevated/95 p-3", changed ? "sticky bottom-24 z-30 border-gold/50 backdrop-blur lg:bottom-4" : "border-border")}>
          <p className={cn("mb-2 text-xs", !complete ? "text-combat" : changed || !state.saved ? "text-ice" : "text-success")} role="status">
            {!complete ? t.incomplete : changed ? t.unsaved : state.saved ? `✓ ${t.saved}` : t.notSaved}
          </p>
          <div className="flex items-center gap-2">
            <Button variant="gold" size="lg" className="h-11 flex-1" disabled={(!changed && state.saved) || !complete || busy !== null} onClick={save}>
              {busy === "save" ? t.saving : t.save}
            </Button>
            {changed && (
              <Button variant="ghost" size="md" className="h-11" disabled={busy !== null} onClick={() => setDraft(structuredClone(state.build))}>
                {t.undo}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
