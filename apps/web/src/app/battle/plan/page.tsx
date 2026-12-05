"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, Minus, Plus, Swords } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getFightBuild, putFightBuild, runSandbox } from "@/lib/api";
import type { FightBuild, FightBuildState, FightCard, SandboxResult } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { OpponentPanel } from "@/components/game/opponent-panel";
import { cardName, dummyName, finisherName, num, perkName, statName, unlockText } from "@/lib/fa";
import { cn } from "@/lib/utils";

type StatKey = "power" | "guard" | "speed" | "tactics";

const stats: { key: StatKey; hint: string }[] = [
  { key: "power", hint: "ضربه‌هات محکم‌تر می‌شن" },
  { key: "guard", hint: "جون بیشتر و ضربه‌ی کمتر می‌خوری" },
  { key: "speed", hint: "زودتر می‌زنی و راحت‌تر جاخالی می‌دی" },
  { key: "tactics", hint: "کمتر خطا می‌ری، ضربه‌ی محکم بیشتر می‌زنی و بهتر دفع می‌کنی" },
];

const phases = ["مرحله‌ی اول (دور ۱ تا ۴)", "مرحله‌ی دوم (دور ۵ تا ۸)", "مرحله‌ی آخر (دور ۹ به بعد)"];

const cardHint: Record<FightCard, string> = {
  RUSH: "محکم می‌زنی ولی راحت‌تر ضربه می‌خوری",
  GUARD: "کمتر ضربه می‌خوری و گاهی جواب می‌دی",
  FEINT: "از دفاع حریف رد می‌شی",
};

const perkHint: Record<string, string> = {
  ICE_BLADE: "گاهی حریف رو یخ می‌زنه و کُندش می‌کنه",
  DEEP_CUT: "گاهی حریف رو زخمی می‌کنه و چند دور جون از دست می‌ده",
  WALL: "اولین ضربه‌ای که می‌خوری کمتر درد داره",
  SECOND_WIND: "وقتی جونت کم شد، یه بار یه کم جون می‌گیری",
  FIRST_STRIKE: "تو مرحله‌ی اول همیشه اول می‌زنی",
  THICK_SKIN: "ضربه‌های محکم حریف کمتر اذیتت می‌کنن",
  HUNTER: "وقتی حریف جونش از تو کمتره، ضربه‌ی محکم بیشتر می‌زنی",
  COOL_HEAD: "تو مرحله‌ی آخر کمتر خطا می‌ری",
  RAGE: "وقتی جونت کم شد، محکم‌تر می‌زنی",
};

function same(a: FightBuild, b: FightBuild) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export default function FightPlanPage() {
  const router = useRouter();
  const [state, setState] = React.useState<FightBuildState | null>(null);
  const [draft, setDraft] = React.useState<FightBuild | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [trial, setTrial] = React.useState<SandboxResult | null>(null);

  const apply = React.useCallback((s: FightBuildState) => {
    setState(s);
    setDraft(structuredClone(s.build));
  }, []);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      apply(await getFightBuild());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    } finally {
      setLoading(false);
    }
  }, [router, apply]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  if (loading && !state) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }
  if (error || !state || !draft) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const { rules, locked } = state;
  const feintStep = state.unlocks?.find((u) => u.key === "FEINT");
  const finisherStep = state.unlocks?.find((u) => u.key === "FINISHERS");
  const cardLocked = (c: string) => c === "FEINT" && feintStep !== undefined && !feintStep.unlocked;
  const finisherLocked = (t: string) => t !== "OPPONENT_HP_BELOW_30" && finisherStep !== undefined && !finisherStep.unlocked;
  const spent = draft.power + draft.guard + draft.speed + draft.tactics;
  const left = rules.budget - spent;
  const changed = !same(draft, state.build);
  const valid = left === 0 && draft.perks.length <= state.perkSlots;

  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      apply(await putFightBuild(draft));
      toast.success("نقشه‌ات ذخیره شد. امشب با همین می‌ری تو دعوا.");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "یه مشکلی پیش اومد. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  async function tryAgainst(dummy: string) {
    if (!draft) return;
    setBusy(true);
    try {
      setTrial(await runSandbox(draft, dummy));
    } catch (err) {
      toast.error(
        err instanceof ApiError && err.status === 429
          ? "تمرین‌های امروزت تموم شد."
          : err instanceof ApiError
            ? err.message
            : "یه مشکلی پیش اومد. دوباره امتحان کن."
      );
    } finally {
      setBusy(false);
    }
  }

  function setStat(key: StatKey, delta: number) {
    if (!draft) return;
    setDraft({ ...draft, [key]: draft[key] + delta });
  }

  function setCard(phase: number, card: FightCard) {
    if (!draft) return;
    const plan = [...draft.plan] as FightBuild["plan"];
    plan[phase] = card;
    setDraft({ ...draft, plan });
  }

  function togglePerk(perk: string) {
    if (!draft) return;
    const has = draft.perks.includes(perk);
    if (!has && draft.perks.length >= state!.perkSlots) {
      toast.error(`فعلاً فقط ${num(state!.perkSlots)} تا مهارت می‌تونی برداری. با بالا رفتن سطح بیشتر می‌شه.`);
      return;
    }
    setDraft({ ...draft, perks: has ? draft.perks.filter((p) => p !== perk) : [...draft.perks, perk] });
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">نقشه‌ی دعوا</h1>
          <p className="text-xs text-text-muted">همه {num(rules.budget)} امتیاز دارن. وسیله‌ها فقط ظاهرن و تو دعوا اثری ندارن.</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/battle">
            <Swords /> دعوا
          </Link>
        </Button>
      </header>

      <OpponentPanel />

      {locked && (
        <Card className="flex items-center gap-3 p-4">
          <Lock className="size-4 text-cash-coin" strokeWidth={1.5} />
          <p className="flex-1 text-sm text-text-muted">نقشه‌ی امشب قفل شده. بعد از دعوا دوباره می‌تونی عوضش کنی.</p>
        </Card>
      )}

      <section aria-label="امتیازها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
          امتیازها • {left === 0 ? "همه‌اش خرج شد" : left > 0 ? `${num(left)} تا مونده` : `${num(-left)} تا زیادی`}
        </span>
        {stats.map((s) => {
          const v = draft[s.key];
          return (
            <Card key={s.key} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold tracking-tight">{statName[s.key]}</p>
                <p className="truncate text-[11px] text-text-muted">{s.hint}</p>
              </div>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`${statName[s.key]} کمتر`}
                disabled={locked || busy || v <= rules.statMin}
                onClick={() => setStat(s.key, -1)}
              >
                <Minus />
              </Button>
              <span className="w-8 text-center font-display text-sm tabular-nums">{num(v)}</span>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`${statName[s.key]} بیشتر`}
                disabled={locked || busy || v >= rules.statMax || left <= 0}
                onClick={() => setStat(s.key, 1)}
              >
                <Plus />
              </Button>
            </Card>
          );
        })}
      </section>

      <section aria-label="کارت‌ها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">کارت هر مرحله</span>
        <p className="text-xs text-text-muted">یورش فریب رو می‌بره، فریب گارد رو، گارد یورش رو. کارتی که ببره، اون مرحله دستت بالاست.</p>
        {feintStep && !feintStep.unlocked && (
          <Card className="flex items-center gap-2 border-cash-coin/30 p-3 text-xs">
            <Lock className="size-4 shrink-0 text-cash-coin" />
            <span className="flex-1">{unlockText.FEINT.how(feintStep.target - feintStep.progress)}</span>
            <Button asChild size="sm" variant="outline">
              <Link href="/street">دعوای کوچه</Link>
            </Button>
          </Card>
        )}
        {phases.map((label, i) => (
          <Card key={label} className="flex flex-col gap-2 p-3">
            <p className="text-sm font-semibold">{label}</p>
            <div className="grid grid-cols-3 gap-2">
              {rules.cards.map((c) => (
                <Button
                  key={c}
                  size="sm"
                  variant={draft.plan[i] === c ? "primary" : "secondary"}
                  aria-pressed={draft.plan[i] === c}
                  disabled={locked || busy || cardLocked(c)}
                  onClick={() => setCard(i, c)}
                >
                  {cardLocked(c) && <Lock />}
                  {cardName[c]}
                </Button>
              ))}
            </div>
            <p className="text-[11px] text-text-muted">{cardHint[draft.plan[i]]}</p>
          </Card>
        ))}
      </section>

      <section aria-label="ضربه‌ی آخر" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">ضربه‌ی آخر (دو برابر، یه بار تو هر دعوا)</span>
        <Card className="flex flex-col gap-2 p-3">
          {rules.triggers.map((t) => (
            <Button
              key={t}
              size="sm"
              variant={draft.finisher === t ? "primary" : "secondary"}
              aria-pressed={draft.finisher === t}
              disabled={locked || busy || finisherLocked(t)}
              onClick={() => setDraft({ ...draft, finisher: t })}
            >
              {finisherLocked(t) && <Lock />}
              {finisherName[t] ?? t}
            </Button>
          ))}
          {finisherStep && !finisherStep.unlocked && (
            <p className="text-[11px] text-cash-coin">{unlockText.FINISHERS.how(finisherStep.target - finisherStep.progress)}</p>
          )}
          <p className="text-[11px] text-text-muted">اگه حریف همون موقع گارد گرفته باشه، ممکنه دفعش کنه.</p>
        </Card>
      </section>

      <section aria-label="مهارت‌ها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
          مهارت‌ها • {num(draft.perks.length)} از {num(state.perkSlots)}
        </span>
        <div className="grid grid-cols-1 gap-2">
          {rules.perks.map((p) => {
            const on = draft.perks.includes(p);
            return (
              <button
                key={p}
                type="button"
                aria-pressed={on}
                disabled={locked || busy}
                onClick={() => togglePerk(p)}
                className={cn(
                  "flex flex-col items-start gap-0.5 rounded-xl border p-3 text-start transition-colors disabled:opacity-50",
                  on ? "border-ice bg-ice/10" : "border-border bg-surface"
                )}
              >
                <span className="font-display text-sm font-semibold">{perkName[p] ?? p}</span>
                <span className="text-[11px] text-text-muted">{perkHint[p]}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11px] text-text-muted">سطح ۳ دو تا و سطح ۶ سه تا مهارت می‌تونی برداری.</p>
      </section>

      <section aria-label="تمرین با آدمک" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">تمرین با آدمک</span>
        <Card className="flex flex-col gap-3 p-3">
          <p className="text-xs text-text-muted">
            همین نقشه رو (حتی قبل از ذخیره) صد بار جلوی یه آدمک امتحان کن. فقط برای یاد گرفتنه و حریف امشبت نیست.
          </p>
          <div className="grid grid-cols-2 gap-2">
            {Object.keys(dummyName).map((d) => (
              <Button key={d} size="sm" variant="secondary" disabled={busy || !valid} onClick={() => tryAgainst(d)}>
                {dummyName[d]}
              </Button>
            ))}
          </div>
          {trial && (
            <p className="text-sm">
              جلوی {dummyName[trial.dummy]} از {num(trial.runs)} دعوا {num(Math.round(trial.winRate * trial.runs))} تا رو بردی.
              <span className="text-xs text-text-muted"> ({num(trial.runsLeft)} تمرین دیگه برای امروز)</span>
            </p>
          )}
        </Card>
      </section>

      <div className="flex items-center justify-between gap-3">
        {changed ? <Badge variant="ice">هنوز ذخیره نشده</Badge> : <span />}
        <div className="flex gap-2">
          <Button variant="ghost" size="sm" disabled={!changed || busy} onClick={() => setDraft(structuredClone(state.build))}>
            برگرد
          </Button>
          <Button size="sm" disabled={locked || !changed || !valid || busy} onClick={save}>
            ذخیره کن
          </Button>
        </div>
      </div>
    </main>
  );
}
