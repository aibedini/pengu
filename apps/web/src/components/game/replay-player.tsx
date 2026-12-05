"use client";

import * as React from "react";
import {
  ChevronLeft, ChevronRight, Crosshair, Flag, Heart,
  Pause, Play, RotateCcw, Shield, SkipBack, SkipForward,
  Sparkles, Swords, Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { FightActor, FightEvent, FightEventType, PenguinLayer } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PenguinRenderer } from "./penguin-renderer";
import { fightLabel, num } from "@/lib/fa";

// --- constants ---
const SPEEDS = [1, 2, 5, 10, 30, 50] as const;
type Speed = (typeof SPEEDS)[number];
const BASE_STEP_MS = 1000;
const REPLAY_LAYERS: PenguinLayer[] = [
  { slot: "HEAD", assetUrl: null, itemName: null },
  { slot: "BODY", assetUrl: null, itemName: null },
  { slot: "GADGET", assetUrl: null, itemName: null },
];
function speedMs(s: Speed) { if (s >= 30) return 30; if (s >= 10) return 100; return BASE_STEP_MS / s; }
type AnimTier = "full" | "short" | "batch" | "instant";
function animTier(s: Speed): AnimTier { if (s <= 5) return "full"; if (s <= 10) return "short"; if (s <= 30) return "batch"; return "instant"; }

const eventIcons: Record<FightEventType, typeof Swords> = {
  ROUND: RotateCcw,
  ATTACK: Swords, HEAVY_ATTACK: Swords, QUICK_ATTACK: Swords,
  DEFEND: Shield, BLOCK: Shield, COUNTER: Zap, DODGE: Zap,
  EFFECT: Sparkles, DAMAGE: Heart, HEAL: Heart, SPECIAL: Sparkles,
  STUN: Zap, BLEED: Heart, FREEZE: Sparkles, SHIELD: Shield, RAGE: Swords, END: Flag,
  CARD: Crosshair, EDGE: Zap, FINISHER: Swords, PARRY: Shield, PERK: Sparkles, JUDGES: Flag,
};

function isKeyEvent(e: FightEvent): boolean {
  if (e.type === "COUNTER" || e.type === "SPECIAL") return true;
  return !!(e.type === "DAMAGE" && e.data.crit);
}

interface HpState { playerHp: number | null; opponentHp: number | null; playerMaxHp: number; opponentMaxHp: number; playerEnergy: number | null; opponentEnergy: number | null; }
function hpFrom(events: FightEvent[], upto: number): HpState {
  const s: HpState = { playerHp: null, opponentHp: null, playerMaxHp: 100, opponentMaxHp: 100, playerEnergy: null, opponentEnergy: null };
  for (let i = 0; i < upto && i < events.length; i++) {
    const d = events[i].data;
    if (typeof d.playerHp === "number") s.playerHp = d.playerHp;
    if (typeof d.opponentHp === "number") s.opponentHp = d.opponentHp;
    if (typeof d.playerMaxHp === "number") s.playerMaxHp = d.playerMaxHp;
    if (typeof d.opponentMaxHp === "number") s.opponentMaxHp = d.opponentMaxHp;
    if (typeof d.playerEnergy === "number") s.playerEnergy = d.playerEnergy;
    if (typeof d.opponentEnergy === "number") s.opponentEnergy = d.opponentEnergy;
  }
  return s;
}

function findRounds(events: FightEvent[]): { startIdx: number; round: number }[] {
  const r: { startIdx: number; round: number }[] = [];
  for (let i = 0; i < events.length; i++) {
    const rd = events[i].data.round;
    if (typeof rd === "number" && (r.length === 0 || rd > r[r.length - 1].round)) r.push({ startIdx: i, round: rd });
  }
  return r;
}

function HpBar({ hp, max, tone }: { hp: number; max: number; tone: "ice" | "combat" }) {
  const pct = Math.max(0, Math.min(100, (hp / max) * 100));
  return <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-elevated"><div className={cn("h-full rounded-full transition-[width] duration-300", tone === "ice" ? "bg-ice" : "bg-combat", pct < 25 && "animate-pulse")} style={{ width: `${pct}%` }} /></div>;
}

// --- main component ---
export function ReplayPlayer({
  events,
  result,
  className,
  art,
}: {
  events: FightEvent[];
  result: "WIN" | "LOSS" | "DRAW";
  className?: string;
  /** optional artwork per side (the /play UI); defaults to the layered penguin */
  art?: { player: React.ReactNode; opponent: React.ReactNode };
}) {
  const [step, setStep] = React.useState(0);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<Speed>(2);
  const [showTimeline, setShowTimeline] = React.useState(false);

  const finished = step >= events.length;
  const current = step > 0 ? events[step - 1] : null;
  const hp = hpFrom(events, step);
  const tier = animTier(speed);
  const ms = speedMs(speed);

  const rounds = React.useMemo(() => findRounds(events), [events]);
  const keyIndices = React.useMemo(() => events.reduce<number[]>((a, e, i) => { if (isKeyEvent(e)) a.push(i); return a; }, []), [events]);

  React.useEffect(() => {
    if (!playing || finished) return;
    const id = setTimeout(() => {
      if (tier === "batch") { const re = rounds.find((r) => r.startIdx > step)?.startIdx; const next = re ? re : Math.min(step + 4, events.length); if (next >= events.length) { setStep(events.length); setPlaying(false); } else setStep(next); }
      else if (tier === "instant") { setStep(events.length); setPlaying(false); }
      else { const next = Math.min(step + 1, events.length); setStep(next); if (next >= events.length) setPlaying(false); }
    }, ms);
    return () => clearTimeout(id);
  }, [playing, step, speed, finished, events.length, tier, ms, rounds]);

  function restart() { setStep(0); setPlaying(true); }
  function seekTo(idx: number) { setStep(Math.max(0, Math.min(idx, events.length))); }
  function prevRound() { const p = [...rounds].reverse().find((r) => r.startIdx < step); seekTo(p ? p.startIdx : 0); }
  function nextRound() { const n = rounds.find((r) => r.startIdx > step); seekTo(n ? n.startIdx : events.length); }
  function jumpToKey(dir: "next" | "prev") {
    if (dir === "next") { const n = keyIndices.find((i) => i >= step); if (n !== undefined) seekTo(n + 1); }
    else { const p = [...keyIndices].reverse().find((i) => i < step - 1); if (p !== undefined) seekTo(p + 1); }
  }

  const summary = React.useMemo(() => {
    let tdP = 0, tdO = 0, cP = 0, cO = 0, ctP = 0, ctO = 0;
    for (const e of events) { if (e.type === "DAMAGE") { const a = e.data.amount ?? 0; if (e.actor === "PLAYER") tdP += a; else if (e.actor === "OPPONENT") tdO += a; if (e.data.crit) { if (e.actor === "PLAYER") cP++; else cO++; } } if (e.type === "COUNTER") { if (e.actor === "PLAYER") ctP++; else ctO++; } }
    return { totalDamageByPlayer: tdP, totalDamageByOpponent: tdO, critsByPlayer: cP, critsByOpponent: cO, countersByPlayer: ctP, countersByOpponent: ctO, totalRounds: rounds.length };
  }, [events, rounds]);

  const actorSide = (a: FightActor) => a === "PLAYER" ? "player" : a === "OPPONENT" ? "opponent" : "system";
  const lungingSide = current && (current.type === "ATTACK" || current.type === "COUNTER" || current.type === "HEAVY_ATTACK" || current.type === "QUICK_ATTACK" || current.type === "SPECIAL") ? actorSide(current.actor) : null;
  const hitSide = current && (current.type === "ATTACK" || current.type === "DAMAGE" || current.type === "COUNTER" || current.type === "HEAVY_ATTACK") ? (current.actor === "PLAYER" ? "opponent" : current.actor === "OPPONENT" ? "player" : null) : null;

  function renderFighter(side: "player" | "opponent") {
    const hpVal = side === "player" ? hp.playerHp : hp.opponentHp;
    const maxHp = side === "player" ? hp.playerMaxHp : hp.opponentMaxHp;
    const energy = side === "player" ? hp.playerEnergy : hp.opponentEnergy;
    const isLunging = lungingSide === side;
    const isHit = hitSide === side;
    return (
      <div className="flex w-28 shrink-0 flex-col items-center gap-2">
        <div className={cn("transition-transform duration-200", isLunging && (tier === "full" ? "translate-x-2 scale-110" : "translate-x-1"), isHit && "animate-shake")}>
          {art ? <div className={side === "opponent" ? "-scale-x-100" : undefined}>{art[side]}</div> : <PenguinRenderer layers={REPLAY_LAYERS} />}
        </div>
        <div className="w-full">{hpVal !== null && <HpBar hp={hpVal} max={maxHp} tone={side === "player" ? "ice" : "combat"} />}</div>
        <p className="font-mono text-xs tabular-nums text-text-muted">{hpVal !== null ? num(hpVal) : "؟"} از {num(maxHp)}{energy !== null && <span className="ms-1 text-amber-400/80">⚡{num(energy)}</span>}</p>
      </div>
    );
  }

  return (
    <Card className={cn("flex flex-col gap-4 p-4", className)}>
      <div className="relative flex items-start justify-center gap-4">
        {renderFighter("player")}
        <span className="mt-12 font-display text-xs font-semibold tracking-[0.2em] text-text-muted">در برابر</span>
        {renderFighter("opponent")}
        {current?.type === "END" && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center animate-in zoom-in-50 fade-in duration-500">
            <span className={cn("rounded-2xl border px-6 py-2 font-display text-3xl font-bold tracking-[0.15em]", result === "WIN" ? "border-success/50 bg-success/15 text-success" : result === "LOSS" ? "border-combat/50 bg-combat/15 text-combat" : "border-border-strong bg-surface-elevated text-text-muted")}>{fightLabel(undefined, result)}</span>
          </span>
        )}
      </div>
      <p className="min-h-5 text-center text-sm text-text-muted">
        {current ? <>{fightLabel(current.data.label, current.type)}{current.data.round && <span className="ms-2 text-xs text-text-muted/60">دور {num(current.data.round)}</span>}</> : finished ? "فیلم تموم شد" : "آماده"}
      </p>
      {/* Progress */}
      <div className="flex items-center gap-2">
        <span className="font-mono text-[10px] tabular-nums text-text-muted/60">{step}/{events.length}</span>
        <div className="relative h-2 flex-1 cursor-pointer rounded-full bg-surface-elevated" onClick={(e) => { const rect = e.currentTarget.getBoundingClientRect(); seekTo(Math.round(((e.clientX - rect.left) / rect.width) * events.length)); }}>
          <div className="h-full rounded-full bg-ice/60 transition-[width] duration-150" style={{ width: `${events.length > 0 ? (step / events.length) * 100 : 0}%` }} />
          {keyIndices.map((i) => <div key={i} className="absolute top-0 h-full w-0.5 bg-amber-400/60" style={{ left: `${(i / events.length) * 100}%` }} />)}
          {rounds.map((r) => <div key={r.round} className="absolute top-0 h-full w-px bg-text-muted/30" style={{ left: `${(r.startIdx / events.length) * 100}%` }} />)}
        </div>
      </div>

      {/* Controls row 1 */}
      <div className="flex items-center justify-center gap-1">
        <Button variant="ghost" size="icon-sm" onClick={() => seekTo(0)} aria-label="از اول"><SkipBack className="size-3.5" /></Button>
        <Button variant="ghost" size="icon-sm" onClick={prevRound} aria-label="دور قبلی"><ChevronLeft className="size-3.5" /></Button>
        <Button variant="secondary" size="sm" onClick={() => finished ? restart() : setPlaying((p) => !p)}>{finished ? <><RotateCcw className="size-4" /> دوباره ببین</> : playing ? <><Pause className="size-4" /> نگه دار</> : <><Play className="size-4" /> پخش</>}</Button>
        <Button variant="ghost" size="icon-sm" onClick={nextRound} aria-label="دور بعدی"><ChevronRight className="size-3.5" /></Button>
        <Button variant="ghost" size="icon-sm" onClick={() => seekTo(events.length)} aria-label="آخرش"><SkipForward className="size-3.5" /></Button>
      </div>
      {/* Controls row 2 */}
      <div className="flex items-center justify-center gap-1">
        {SPEEDS.map((s) => <Button key={s} variant={speed === s ? "secondary" : "ghost"} size="icon-sm" className="font-mono text-[10px] font-bold" onClick={() => setSpeed(s)}>{s}x</Button>)}
        <span className="mx-1 text-text-muted/30">•</span>
        <Button variant="ghost" size="icon-sm" onClick={() => jumpToKey("prev")}><Crosshair className="size-3.5 -scale-x-100" /></Button>
        <Button variant="ghost" size="icon-sm" onClick={() => jumpToKey("next")}><Crosshair className="size-3.5" /></Button>
        <Button variant={showTimeline ? "secondary" : "ghost"} size="icon-sm" onClick={() => setShowTimeline((v) => !v)}><Sparkles className="size-3.5" /></Button>
      </div>
      {/* Summary (at end) */}
      {finished && (
        <div className="grid grid-cols-3 gap-2 border-t border-border pt-3">
          <div className="text-center"><p className="font-mono text-lg font-bold tabular-nums text-ice">{num(summary.totalDamageByPlayer)}</p><p className="text-[10px] text-text-muted">آسیبی که زدی</p><p className="text-[10px] text-text-muted/70">{num(summary.critsByPlayer)} محکم • {num(summary.countersByPlayer)} ضدحمله</p></div>
          <div className="text-center"><p className="font-mono text-lg font-bold tabular-nums">{num(summary.totalRounds)}</p><p className="text-[10px] text-text-muted">دورها</p></div>
          <div className="text-center"><p className="font-mono text-lg font-bold tabular-nums text-combat">{num(summary.totalDamageByOpponent)}</p><p className="text-[10px] text-text-muted">آسیبی که خوردی</p><p className="text-[10px] text-text-muted/70">{num(summary.critsByOpponent)} محکم • {num(summary.countersByOpponent)} ضدحمله</p></div>
        </div>
      )}
      {/* Timeline (collapsible) */}
      {showTimeline && (
        <div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto border-t border-border pt-2">
          {events.map((event, i) => {
            const Icon = eventIcons[event.type] || Sparkles;
            const key = isKeyEvent(event);
            return (
              <button key={event.seq} onClick={() => seekTo(i + 1)} className={cn("flex items-center gap-1.5 rounded px-1 py-0.5 text-start text-[11px] hover:bg-surface-elevated", i < step ? (i === step - 1 ? "bg-ice/10 text-ice" : "text-text-muted/60") : "text-text-muted/30")}>
                <Icon className={cn("size-3 shrink-0", key && "text-amber-400")} />
                <span className="w-8 shrink-0 font-mono text-[10px] tabular-nums text-text-muted/50">{num(event.seq)}</span>
                <span className="truncate">{fightLabel(event.data.label, event.type)}{event.data.round && <span className="ms-1 text-text-muted/40">دور {num(event.data.round)}</span>}</span>
                {key && <span className="ms-auto shrink-0 text-[9px] text-amber-400/70">مهم</span>}
              </button>
            );
          })}
        </div>
      )}
      {/* Event log */}
      {!showTimeline && step > 0 && (
        <div className="flex max-h-36 flex-col-reverse gap-1 overflow-y-auto border-t border-border pt-3">
          {events.slice(0, step).reverse().slice(0, tier === "instant" ? 3 : tier === "batch" ? 8 : 20).map((event) => {
            const Icon = eventIcons[event.type] || Sparkles;
            return (
              <div key={event.seq} className={cn("flex items-center gap-2 text-xs", event.seq === current?.seq ? "text-ice" : "text-text-muted")}>
                <Icon className={cn("size-3 shrink-0", isKeyEvent(event) && "text-amber-400")} />
                <span className="w-6 font-mono text-[10px] tabular-nums text-text-muted/50">{num(event.seq)}</span>
                <span className="truncate">{fightLabel(event.data.label, event.type)}{event.actor !== "SYSTEM" && <span className="text-text-muted/60"> • {event.actor === "PLAYER" ? "تو" : "حریف"}</span>}{event.data.round && <span> دور {num(event.data.round)}</span>}</span>
              </div>
            );
          })}
        </div>
      )}
      {step === 0 && !showTimeline && <p className="text-center text-xs text-text-muted">دکمه‌ی پخش رو بزن تا دعوا رو ببینی.</p>}
    </Card>
  );
}
