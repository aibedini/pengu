"use client";

import * as React from "react";
import {
  Flag,
  Heart,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { FightActor, FightEvent, FightEventType } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PenguinRenderer } from "./penguin-renderer";

const eventIcons: Record<FightEventType, typeof Swords> = {
  ATTACK: Swords,
  DEFEND: Shield,
  COUNTER: Zap,
  EFFECT: Sparkles,
  DAMAGE: Heart,
  HEAL: Heart,
  END: Flag,
};

const STEP_MS = 1100;

function hpFrom(events: FightEvent[], upto: number) {
  let playerHp: number | null = null;
  let opponentHp: number | null = null;
  let playerMaxHp = 100;
  let opponentMaxHp = 100;
  for (let i = 0; i < upto && i < events.length; i++) {
    const d = events[i].data;
    if (typeof d.playerHp === "number") playerHp = d.playerHp;
    if (typeof d.opponentHp === "number") opponentHp = d.opponentHp;
    if (typeof d.playerMaxHp === "number") playerMaxHp = d.playerMaxHp;
    if (typeof d.opponentMaxHp === "number") opponentMaxHp = d.opponentMaxHp;
  }
  return { playerHp, opponentHp, playerMaxHp, opponentMaxHp };
}

function HpBar({
  hp,
  max,
  tone,
}: {
  hp: number;
  max: number;
  tone: "ice" | "combat";
}) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-500 ease-out-expo",
          tone === "ice" ? "bg-ice" : "bg-combat"
        )}
        style={{ width: `${Math.max(0, Math.min(100, (hp / max) * 100))}%` }}
      />
    </div>
  );
}

/**
 * Deterministic fight replay: steps through server-provided events on a timer.
 * Never invents outcomes — HP bars only render when events carry hp fields.
 */
export function ReplayPlayer({
  events,
  result,
  className,
}: {
  events: FightEvent[];
  result: "WIN" | "LOSS" | "DRAW";
  className?: string;
}) {
  const [step, setStep] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<1 | 2>(1);

  const finished = step >= events.length;
  const current = step > 0 ? events[step - 1] : null;
  const hp = hpFrom(events, step);
  const hasHp = hp.playerHp !== null || hp.opponentHp !== null;

  React.useEffect(() => {
    if (!playing || finished) return;
    const id = setTimeout(() => {
      const next = Math.min(step + 1, events.length);
      setStep(next);
      if (next >= events.length) setPlaying(false);
    }, STEP_MS / speed);
    return () => clearTimeout(id);
  }, [playing, step, speed, finished, events.length]);

  function restart() {
    setStep(0);
    setPlaying(true);
  }

  const actorSide = (actor: FightActor) =>
    actor === "PLAYER" ? "player" : actor === "OPPONENT" ? "opponent" : "system";

  const lungingSide =
    current && (current.type === "ATTACK" || current.type === "COUNTER")
      ? actorSide(current.actor)
      : null;
  const hitSide =
    current && (current.type === "ATTACK" || current.type === "DAMAGE" || current.type === "COUNTER")
      ? current.actor === "PLAYER"
        ? "opponent"
        : current.actor === "OPPONENT"
          ? "player"
          : null
      : null;
  const shieldSide =
    current && current.type === "DEFEND" ? actorSide(current.actor) : null;
  const effectSide =
    current && current.type === "EFFECT" ? actorSide(current.actor) : null;
  const healSide = current && current.type === "HEAL" ? actorSide(current.actor) : null;
  const damageSide =
    current && current.type === "DAMAGE" ? actorSide(current.actor) : null;

  function renderFighter(side: "player" | "opponent") {
    const isPlayer = side === "player";
    return (
      <div className="relative flex flex-1 flex-col items-center gap-2">
        <div
          className={cn(
            "relative w-full max-w-28 transition-transform duration-300 ease-out-expo",
            !isPlayer && "-scale-x-100",
            lungingSide === side && (isPlayer ? "translate-x-4" : "-translate-x-4")
          )}
        >
          <PenguinRenderer layers={[]} />
          {/* hit flash */}
          {hitSide === side && current && (
            <span
              key={`flash-${current.seq}`}
              className="absolute inset-0 animate-glow-pulse rounded-2xl bg-combat/25"
            />
          )}
          {/* shield flash */}
          {shieldSide === side && current && (
            <span
              key={`shield-${current.seq}`}
              className="absolute inset-0 flex items-center justify-center animate-in fade-in zoom-in-50 duration-300"
            >
              <Shield className="size-10 text-ice" strokeWidth={1.5} />
            </span>
          )}
          {/* effect sparkle */}
          {effectSide === side && current && (
            <span
              key={`effect-${current.seq}`}
              className="absolute inset-0 flex items-center justify-center animate-in fade-in zoom-in-50 duration-300"
            >
              <Sparkles className="size-10 text-epic" strokeWidth={1.5} />
            </span>
          )}
          {/* floating damage / heal numbers */}
          {damageSide === side && current?.data.amount !== undefined && (
            <span
              key={`dmg-${current.seq}`}
              className="absolute -top-2 left-1/2 -translate-x-1/2 font-display text-xl font-bold tabular-nums text-combat animate-in fade-in slide-in-from-bottom-2 duration-300"
            >
              −{current.data.amount}
            </span>
          )}
          {healSide === side && current?.data.amount !== undefined && (
            <span
              key={`heal-${current.seq}`}
              className="absolute -top-2 left-1/2 -translate-x-1/2 font-display text-xl font-bold tabular-nums text-success animate-in fade-in slide-in-from-bottom-2 duration-300"
            >
              +{current.data.amount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted">
          {isPlayer ? "You" : "Opponent"}
        </span>
        {hasHp && (
          <HpBar
            hp={(isPlayer ? hp.playerHp : hp.opponentHp) ?? (isPlayer ? hp.playerMaxHp : hp.opponentMaxHp)}
            max={isPlayer ? hp.playerMaxHp : hp.opponentMaxHp}
            tone={isPlayer ? "ice" : "combat"}
          />
        )}
      </div>
    );
  }

  return (
    <Card className={cn("flex flex-col gap-4 overflow-hidden p-4", className)}>
      {/* Arena */}
      <div className="relative flex items-start gap-4">
        {renderFighter("player")}
        <span className="mt-12 font-display text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">
          vs
        </span>
        {renderFighter("opponent")}
        {/* END stamp */}
        {current?.type === "END" && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center animate-in zoom-in-50 fade-in duration-500">
            <span
              className={cn(
                "rounded-2xl border px-6 py-2 font-display text-3xl font-bold uppercase tracking-[0.15em]",
                result === "WIN"
                  ? "border-success/50 bg-success/15 text-success"
                  : result === "LOSS"
                    ? "border-combat/50 bg-combat/15 text-combat"
                    : "border-border-strong bg-surface-elevated text-text-muted"
              )}
            >
              {result}
            </span>
          </span>
        )}
      </div>

      {/* Current event caption */}
      <p className="min-h-5 text-center text-sm text-text-muted">
        {current ? (current.data.label ?? current.type) : finished ? "Replay finished" : "Ready"}
      </p>

      {/* Controls */}
      <div className="flex items-center justify-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => (finished ? restart() : setPlaying((p) => !p))}
        >
          {finished ? <RotateCcw /> : playing ? <Pause /> : <Play />}
          {finished ? "Replay" : playing ? "Pause" : "Play"}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setSpeed((s) => (s === 1 ? 2 : 1))}
          aria-label="Toggle speed"
        >
          {speed}x
        </Button>
        <Button variant="ghost" size="sm" onClick={() => { setPlaying(false); setStep(0); }}>
          <RotateCcw />
          Reset
        </Button>
      </div>

      {/* Event log strip */}
      <div className="flex max-h-36 flex-col-reverse gap-1 overflow-y-auto border-t border-border pt-3">
        {events
          .slice(0, step)
          .map((event) => ({ event, i: event.seq }))
          .reverse()
          .map(({ event }) => {
            const Icon = eventIcons[event.type];
            const isLatest = event.seq === current?.seq;
            return (
              <div
                key={event.seq}
                className={cn(
                  "flex items-center gap-2 text-xs transition-colors duration-300",
                  isLatest ? "text-ice" : "text-text-muted"
                )}
              >
                <Icon className="size-3 shrink-0" />
                <span className="tabular-nums text-text-muted/60">#{event.seq}</span>
                <span className="truncate">
                  {event.data.label ?? event.type}
                  {event.actor !== "SYSTEM" && (
                    <span className="text-text-muted/60">
                      {" "}
                      · {event.actor === "PLAYER" ? "you" : "opponent"}
                    </span>
                  )}
                </span>
              </div>
            );
          })}
        {step === 0 && (
          <p className="text-xs text-text-muted">Press play to run the replay.</p>
        )}
      </div>
    </Card>
  );
}
