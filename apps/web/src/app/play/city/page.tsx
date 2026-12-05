"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Crown, Factory, MessagesSquare, Swords, Truck, Users } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getTurf, moveDistrict } from "@/lib/api";
import type { DistrictStanding, RacketKey, TurfResponse } from "@/lib/types";
import { cityText as t, dateTimeFa, districtName, goodName, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { FightClock } from "@/components/play/fight-clock";
import { goodArt } from "@/components/play/hud";
import { useShell } from "@/components/play/shell-data";

const districtArt: Record<RacketKey, string> = {
  ice: "districts/old_quarter",
  pearls: "districts/pearl_row",
  contraband: "districts/dockside",
  arms: "districts/iron_yard",
};

/** Isometric spot for a district from its grid x/y (percent of the map box). */
function spot(d: DistrictStanding) {
  return { left: 50 + (d.x - d.y) * 29, top: 21 + (d.x + d.y) * 29 };
}

/** Handoff page 05: one frozen city, four districts, yours highlighted. */
export default function CityPage() {
  const shell = useShell();
  const [turf, setTurf] = React.useState<TurfResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [selected, setSelected] = React.useState<number | null>(null);
  const [confirm, setConfirm] = React.useState(false);
  const [moving, setMoving] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setError(null);
    try {
      setTurf(await getTurf());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.loadFailed);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  if (error && !turf) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }
  if (!turf) {
    return (
      <div className="flex flex-col gap-3 px-4 py-4" aria-busy="true">
        <div className="h-12 w-40 animate-pulse rounded-xl bg-surface" />
        <div className="aspect-square w-full animate-pulse rounded-2xl bg-surface sm:aspect-[16/11]" />
      </div>
    );
  }

  const mine = turf.me.districtId;
  const current = selected ?? mine;
  const sel = turf.districts.find((d) => d.id === current) ?? turf.districts[0];
  const controller = turf.lastWar.find((r) => r.won);
  const lastBy = new Map(turf.lastWar.map((r) => [r.districtId, r]));
  const moveLocked = turf.me.moveAvailableAt !== null;
  const last = lastBy.get(sel.id);

  async function doMove() {
    setMoving(true);
    try {
      await moveDistrict(sel.id);
      toast.success(t.moved(districtName(sel.name)));
      setConfirm(false);
      setSelected(null);
      shell.refresh();
      await refetch();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.moveFailed);
    } finally {
      setMoving(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Art src="navigation/city" size={32} />
          <div>
            <h1 className="text-xl font-bold">{t.title}</h1>
            <p className="text-xs text-text-muted">
              {controller ? t.holder(districtName(controller.districtName)) : t.noHolder}
            </p>
          </div>
        </div>
        <Button asChild variant="secondary" className="min-h-11">
          <Link href="/play/messages?tab=family">
            <MessagesSquare aria-hidden /> {t.chat}
          </Link>
        </Button>
      </header>

      {/* The map */}
      <section
        aria-label={t.mapLabel}
        className="relative isolate aspect-square w-full overflow-hidden rounded-2xl border border-border sm:aspect-[16/10]"
        style={{ background: "radial-gradient(ellipse at 50% 50%, #2b3f57 0%, #182739 50%, #0b111b 100%)" }}
      >
        {/* frozen roads between districts */}
        <div
          aria-hidden
          className="absolute left-1/2 top-1/2 aspect-square w-[70%]"
          style={{ transform: "translate(-50%,-46%) scaleY(0.88) rotate(45deg)" }}
        >
          <div className="absolute inset-0 rounded-3xl border border-white/10 bg-[#22354b]" />
          <div className="absolute inset-y-0 left-1/2 w-[7%] -translate-x-1/2 bg-[#3d556f]/70" />
          <div className="absolute inset-x-0 top-1/2 h-[7%] -translate-y-1/2 bg-[#3d556f]/70" />
        </div>
        {/* centre plaza: who holds the city */}
        <div className="absolute left-1/2 top-[50%] z-[5] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center">
          <Link
            href="/play/godfather"
            aria-label={t.godfather}
            className="flex size-14 items-center justify-center rounded-full border border-gold/50 bg-background/80 shadow-lg sm:size-16"
          >
            {controller ? (
              <Art src="characters/godfather" size={52} className="h-auto w-[80%]" />
            ) : (
              <Crown className="size-6 text-text-muted" aria-hidden />
            )}
          </Link>
        </div>

        {turf.districts.map((d) => {
          const p = spot(d);
          const isMine = d.id === mine;
          const isSel = d.id === sel.id;
          const holds = lastBy.get(d.id)?.won;
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => setSelected(d.id)}
              aria-pressed={isSel}
              aria-label={`${districtName(d.name)}${isMine ? `، ${t.yourHome}` : ""}${holds ? `، ${t.holdsCity}` : ""}`}
              className="group absolute flex w-[38%] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 sm:w-[30%]"
              style={{ left: `${p.left}%`, top: `${p.top}%`, zIndex: 10 + d.x + d.y }}
            >
              <span
                aria-hidden
                className={cn(
                  "absolute inset-x-[8%] top-[20%] h-[50%] rounded-[50%] blur-lg transition-opacity",
                  isSel ? "bg-gold/40 opacity-100" : isMine ? "bg-ice/30 opacity-100" : "opacity-0 group-hover:bg-ice/20 group-hover:opacity-100"
                )}
              />
              <Art src={districtArt[d.racket]} size={132} className="relative h-auto w-full drop-shadow-[0_8px_10px_rgba(0,0,0,0.5)]" />
              <span
                className={cn(
                  "relative flex max-w-full items-center gap-1.5 rounded-xl border px-2 py-1 text-start backdrop-blur",
                  isSel ? "border-gold bg-background/90" : isMine ? "border-ice/60 bg-background/85" : "border-border bg-background/80"
                )}
              >
                <Art src={goodArt[d.racket]} size={18} />
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-xs font-semibold">{districtName(d.name)}</span>
                  <span className="truncate text-[10px] text-text-muted">{goodName[d.racket]}</span>
                </span>
                {holds && <Crown className="size-3.5 shrink-0 text-gold" aria-hidden />}
              </span>
              {isMine && (
                <span className="relative rounded-full bg-ice px-2 text-[10px] font-bold leading-5 text-on-ice">{t.yourHome}</span>
              )}
            </button>
          );
        })}
      </section>

      {/* Selected district */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4" aria-live="polite">
        <div className="flex items-center gap-3">
          <Art src={districtArt[sel.racket]} size={64} className="h-auto w-16" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-2 text-base font-bold">
              {districtName(sel.name)}
              {lastBy.get(sel.id)?.won && <Crown className="size-4 text-gold" aria-label={t.holdsCity} />}
            </p>
            <p className="text-xs text-text-muted">{t.racket(goodName[sel.racket])}</p>
          </div>
          {sel.id === mine && (
            <span className="flex items-center gap-1 rounded-full bg-ice/15 px-2 py-1 text-[11px] font-semibold text-ice">
              <Users className="size-3" aria-hidden /> {t.yourHome}
            </span>
          )}
        </div>
        <dl className="grid grid-cols-3 gap-2 text-center">
          {[
            [t.families, sel.families],
            [t.tonight, sel.lockedTonight],
            [t.nightsWon, sel.nightsWon],
          ].map(([k, v]) => (
            <div key={k as string} className="rounded-xl bg-background/50 p-2">
              <dd className="text-lg font-bold tabular-nums">{num(v as number)}</dd>
              <dt className="text-[11px] text-text-muted">{k}</dt>
            </div>
          ))}
        </dl>
        {last && (
          <p className="text-xs text-text-muted">
            {t.lastScore}: <bdi className="font-semibold text-text-primary">{num(Math.round(last.scoreMilli / 10))}٪</bdi>
          </p>
        )}
        {sel.id === mine ? (
          <p className="text-xs text-text-muted">{t.teamNote}</p>
        ) : (
          <div className="flex flex-col gap-1">
            <Button variant="secondary" className="min-h-11" disabled={moveLocked} onClick={() => setConfirm(true)}>
              <Truck aria-hidden /> {t.moveHere}
            </Button>
            {moveLocked && turf.me.moveAvailableAt && (
              <p className="text-center text-[11px] text-text-muted">{t.moveWhen(dateTimeFa(turf.me.moveAvailableAt))}</p>
            )}
          </div>
        )}
      </section>

      {/* Tonight + district places */}
      <section className="flex flex-col gap-3 rounded-2xl border border-combat/40 bg-surface p-4">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <Swords className="size-4 text-combat" aria-hidden /> {t.warTitle}
          </span>
          <span className="text-xs text-text-muted">
            {t.warLeft} <FightClock className="font-semibold tabular-nums text-text-primary" />
          </span>
        </div>
        <p className="text-xs text-text-muted">{t.warStake(num(turf.fightStakeCoins), num(turf.stakeCoins))}</p>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button asChild variant="gold" className="min-h-11">
            <Link href="/play/battle">
              <Swords aria-hidden /> {t.getReady}
            </Link>
          </Button>
          <Button asChild variant="secondary" className="min-h-11">
            <Link href="/play/war">{t.liveTable}</Link>
          </Button>
        </div>
      </section>

      <ul className="grid gap-2 sm:grid-cols-2">
        <PlaceLink href="/play/district" icon={<Factory className="size-5" aria-hidden />} title={t.workshop} />
        <PlaceLink href="/play/godfather" icon={<Crown className="size-5" aria-hidden />} title={t.godfather} />
      </ul>

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="theme-noir">
          <DialogHeader>
            <DialogTitle>{t.moveTitle(districtName(sel.name))}</DialogTitle>
            <DialogDescription>{t.moveBody(districtName(sel.name), goodName[sel.racket])}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" className="min-h-11">
                {t.moveNo}
              </Button>
            </DialogClose>
            <Button variant="gold" className="min-h-11" onClick={doMove} disabled={moving}>
              {moving ? t.moving : t.moveYes}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlaceLink({ href, icon, title }: { href: string; icon: React.ReactNode; title: string }) {
  return (
    <li>
      <Link
        href={href}
        className="flex min-h-14 items-center gap-3 rounded-xl border border-border bg-surface px-3 hover:border-border-strong"
      >
        <span className="flex size-10 items-center justify-center rounded-lg bg-gold/10 text-gold">{icon}</span>
        <span className="flex-1 text-sm font-semibold">{title}</span>
        <ChevronLeft className="size-4 text-text-muted" aria-hidden />
      </Link>
    </li>
  );
}
