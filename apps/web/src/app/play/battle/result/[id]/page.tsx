"use client";

import * as React from "react";
import Link from "next/link";
import { CircleHelp, Lightbulb, Minus, SearchX, ShieldCheck, Swords, Trophy, X } from "lucide-react";

import { ApiError, getFight } from "@/lib/api";
import type { FightDetail } from "@/lib/types";
import { dateFa, districtName, fightNote, resultText as t, signed } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { FightAnalysisCard } from "@/components/game/fight-analysis";
import { LoadingState } from "@/components/game/loading-state";
import { ReplayPlayer } from "@/components/game/replay-player";
import { RevengeButton } from "@/components/game/revenge-button";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { ShareButton } from "@/components/play/share-button";
import { useShell } from "@/components/play/shell-data";

const VERDICT = {
  WIN: { icon: Trophy, tone: "text-success", ring: "border-success/40 bg-success/10" },
  LOSS: { icon: X, tone: "text-combat", ring: "border-combat/40 bg-combat/10" },
  DRAW: { icon: Minus, tone: "text-text-muted", ring: "border-border-strong bg-surface-elevated" },
} as const;

function Gain({ art, label, value, tag }: { art?: string; label: string; value: number; tag?: string }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 px-2 py-3">
      {art ? <Art src={art} size={28} /> : <Swords className="size-6 text-ice" aria-hidden />}
      <div className="min-w-0">
        <p className={cn("text-lg font-bold tabular-nums", value > 0 ? "text-success" : value < 0 ? "text-combat" : "text-text-muted")}>
          <bdi>{signed(value)}</bdi>
        </p>
        <p className="flex items-center gap-1 text-[11px] text-text-muted">
          {label}
          {tag && <span className="rounded bg-gold px-1 text-[10px] font-semibold text-on-gold">{tag}</span>}
        </p>
      </div>
    </div>
  );
}

/** Replay and result (handoff 19). The server decides the outcome; the player only plays it back. */
export default function PlayFightResult({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const shell = useShell();
  const [fight, setFight] = React.useState<FightDetail | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);

  const load = React.useCallback(() => {
    setError(null);
    getFight(id).then(setFight, (err) => setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK")));
  }, [id]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error && [403, 404, 409, 400].includes(error.status)) {
    const msg = error.status === 409 ? t.notSettled : error.status === 403 ? t.notYours : t.notFoundSub;
    return (
      <div className="flex flex-1 flex-col gap-4 px-4 py-4">
        <BackHeader href="/play/battle" back={t.back} title={t.title} />
        <div className="flex flex-col items-center gap-3 rounded-xl border border-border bg-surface p-6 text-center">
          <SearchX className="size-8 text-text-muted" aria-hidden />
          <p className="font-bold">{error.status === 409 ? t.title : t.notFound}</p>
          <p className="text-sm text-text-muted">{msg}</p>
          <Button asChild variant="secondary" className="h-11">
            <Link href="/play/battle">{t.back}</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </div>
    );
  }
  if (!fight) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </div>
    );
  }

  const s = fight.summary;
  const v = VERDICT[s.result];
  const VIcon = v.icon;
  const date = dateFa(fight.night ?? s.foughtAt);
  const rank = shell.progress?.rank.key ?? "associate";
  const foe = fight.opponent ?? null;
  const testMoney = shell.home?.fakeMoneyMode !== false;

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <BackHeader href="/play/battle" back={t.back} title={t.title} sub={t.sub(date)} />

      {/* Hero: both fighters and the verdict */}
      <section aria-label={t.verdict[s.result]} className="overflow-hidden rounded-xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background">
        <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 px-3 pt-4">
          <div className="flex flex-col items-center gap-1 text-center">
            <Art src={`characters/${rank}`} size={112} className="drop-shadow-lg" />
            <p className="max-w-full truncate text-sm font-bold">{shell.me?.user.username ?? t.you}</p>
            <p className="text-[11px] text-text-muted">{t.you}</p>
          </div>
          <span className="mb-10 text-2xl font-black italic text-gold" aria-label={t.vs}>VS</span>
          <div className="flex flex-col items-center gap-1 text-center">
            <Art src="portraits/stern" size={112} className="drop-shadow-lg" />
            <p className="max-w-full truncate text-sm font-bold">{foe?.username ?? t.ghost}</p>
            <p className="text-[11px] text-text-muted">
              {foe ? [foe.district && t.district(districtName(foe.district)), t.level(foe.level)].filter(Boolean).join(" • ") : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-col items-center gap-1 px-4 pt-3 pb-4 text-center">
          <span className={cn("flex items-center gap-2 rounded-full border px-5 py-1.5 text-2xl font-black", v.ring, v.tone)}>
            <VIcon className="size-6" aria-hidden />
            {t.verdict[s.result]}
          </span>
          <p className="text-xs text-text-muted">{t.verdictSub[s.result]}</p>
        </div>
        <div className="flex divide-x divide-border border-t border-border rtl:divide-x-reverse" aria-label={t.gains}>
          <Gain art="resources/coin" label={t.coins} value={s.coinsDelta} tag={testMoney ? t.testTag : undefined} />
          <Gain art="resources/xp" label={t.xp} value={s.xpDelta} />
          <Gain label={t.rating} value={s.ratingDelta} />
        </div>
      </section>

      {/* Replay */}
      <section aria-labelledby="replay-h" className="flex flex-col gap-2">
        <h2 id="replay-h" className="text-sm font-bold">
          {t.replay}
        </h2>
        {fight.events.length > 0 ? (
          <ReplayPlayer
            events={fight.events}
            result={s.result}
            art={{ player: <Art src={`characters/${rank}`} size={88} />, opponent: <Art src="portraits/stern" size={88} /> }}
          />
        ) : (
          <p className="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted">{t.noReplay}</p>
        )}
      </section>

      {fight.explanation.length > 0 && (
        <section aria-labelledby="why-h" className="flex flex-col gap-2">
          <h2 id="why-h" className="flex items-center gap-2 text-sm font-bold">
            <CircleHelp className="size-4 text-ice" aria-hidden /> {t.why}
          </h2>
          <ul className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4">
            {fight.explanation.map((line, i) => (
              <li key={i} className="flex gap-2 text-sm leading-relaxed text-text-muted">
                <span className="mt-2 size-1.5 shrink-0 rounded-full bg-ice" aria-hidden />
                {fightNote(line)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {fight.recommendation && (
        <div className="flex items-start gap-3 rounded-xl border border-ice/30 bg-ice/5 p-4">
          <Lightbulb className="mt-0.5 size-5 shrink-0 text-ice" aria-hidden />
          <div>
            <p className="text-xs font-semibold text-text-muted">{t.tip}</p>
            <p className="mt-1 text-sm leading-relaxed">{fightNote(fight.recommendation)}</p>
          </div>
        </div>
      )}

      <FightAnalysisCard fightId={s.id} />

      {s.result === "LOSS" && foe && <RevengeButton fightId={s.id} />}

      <ShareButton kind="night" id={s.id} className="h-11" />

      <Button asChild variant="gold" size="lg" className="h-12">
        <Link href="/play/battle/plan">{t.editPlan}</Link>
      </Button>

      <p className="text-center text-xs text-text-muted">
        <Link href={`/play/battle/verify/${s.id}`} className="inline-flex min-h-11 items-center gap-1 underline underline-offset-4">
          <ShieldCheck className="size-4" aria-hidden /> {t.verify}
        </Link>
        <span className="block text-[10px] text-text-muted/70">
          <bdi>{t.rules(fight.configVersion)}</bdi>
        </span>
      </p>
    </div>
  );
}
