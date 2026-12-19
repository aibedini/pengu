"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ClipboardList, Hammer, Info, X } from "lucide-react";

import { getMissions } from "@/lib/api";
import type { MissionBoard } from "@/lib/types";
import { buildingAbout, buildingEffect, buildingName, districtName, duration, safehouseText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { CostLine } from "@/components/play/cost-line";
import { Plot, type PlotState } from "@/components/play/plot";
import { buildingArt, requirementText, safehouseModel, SLOTS, useNow } from "@/components/play/safehouse-lib";
import { useHideout } from "@/components/play/use-hideout";
import { TodoCard } from "@/components/play/todo-card";

/**
 * Lot positions in the scene (percent of width/height, centre of the plot).
 * Lot 0 (headquarters) sits at the top; the rest step down like an isometric yard.
 */
const LOTS: [number, number][] = [
  [50, 14],
  [22, 33], [78, 33],
  [13, 46], [50, 46], [87, 46],
  [30, 61], [70, 61],
  [13, 76], [50, 76], [87, 76],
  [50, 90],
];

/** The back yard: lots 12-21, opened by the newer buildings. */
const BACK_LOTS: [number, number][] = [
  [22, 20], [78, 20],
  [13, 36], [50, 33], [87, 36],
  [30, 53], [70, 53],
  [13, 71], [50, 70], [87, 71],
];

const DECOR: { src: string; x: number; y: number; w: number }[] = [
  { src: "environment/pine_large", x: 6, y: 18, w: 9 },
  { src: "environment/pine_small", x: 92, y: 16, w: 7 },
  { src: "environment/lamp_left", x: 31, y: 13, w: 4 },
  { src: "environment/lamp_right", x: 69, y: 13, w: 4 },
  { src: "environment/pine_small", x: 4, y: 62, w: 7 },
  { src: "environment/pine_large", x: 95, y: 63, w: 8 },
  { src: "environment/snowbank_b", x: 80, y: 94, w: 12 },
  { src: "environment/crate", x: 22, y: 93, w: 5 },
];

export default function SafehousePage() {
  const { hideout, fetchedAt, offset, error, busy, refetch, build } = useHideout();
  const clientNow = useNow();
  const now = clientNow + offset; // server time
  const [selected, setSelected] = React.useState<number | null>(null);
  const [yard, setYard] = React.useState<0 | 1>(0);
  const [missions, setMissions] = React.useState<MissionBoard | null>(null);

  React.useEffect(() => {
    getMissions().then(setMissions, () => setMissions(null));
  }, []);

  if (error && !hideout) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }

  if (!hideout) {
    return (
      <div className="flex flex-col gap-3 px-4 py-4" aria-busy="true">
        <div className="h-12 w-48 animate-pulse rounded-xl bg-surface" />
        <div className="aspect-[4/5] w-full animate-pulse rounded-2xl bg-surface sm:aspect-[16/11]" />
      </div>
    );
  }

  const m = safehouseModel(hideout, fetchedAt, clientNow, busy);
  const daily = missions?.daily ?? [];
  const dailyDone = daily.filter((d) => d.progress >= d.target).length;
  const anyReady = daily.some((d) => d.ready);
  const firstEmpty = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !m.bySlot.has(i) && m.queue?.slot !== i);
  const canFoundSomething = m.unbuilt.some(m.canBuild);
  const anythingOpen = m.unbuilt.some((o) => !m.isLocked(o));
  const opened = selected === null ? null : (m.bySlot.get(selected) ?? null);
  const q = m.queue;
  const qPct = q
    ? Math.min(100, ((now - Date.parse(q.startedAt)) / (Date.parse(q.finishesAt) - Date.parse(q.startedAt))) * 100)
    : 0;

  return (
    <div className="flex flex-col gap-3 px-4 py-4">
      {/* Title row + tasks */}
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Art src="navigation/safehouse" size={32} />
          <div>
            <h1 className="text-xl font-bold">{t.title}</h1>
            <p className="text-xs text-text-muted">
              {m.hq ? t.hqLevel(m.hq.level) : null} · {districtName(hideout.district.name)}
            </p>
          </div>
        </div>
        <Link
          href="/play/missions"
          className="relative flex min-h-11 items-center gap-2 rounded-xl border border-border bg-surface px-3 text-xs hover:border-border-strong"
        >
          <ClipboardList className="size-4 text-gold" aria-hidden />
          <span className="flex flex-col leading-tight">
            <span className="text-text-muted">{t.tasks}</span>
            <bdi className="font-semibold tabular-nums">{missions ? t.tasksCount(dailyDone, daily.length) : "…"}</bdi>
          </span>
          {anyReady && <span className="absolute -top-1 -end-1 size-3 rounded-full bg-combat ring-2 ring-background" />}
        </Link>
      </header>

      <TodoCard />

      {/* Construction overlay */}
      <Link
        href="/play/queue"
        className={cn(
          "flex min-h-11 items-center gap-3 rounded-xl border px-3 py-2 text-xs",
          q ? "border-ice/40 bg-ice/10" : "border-border bg-surface"
        )}
      >
        <Hammer className={cn("size-4 shrink-0", q ? "text-ice" : "text-text-muted")} aria-hidden />
        {q ? (
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex justify-between gap-2">
              <span className="truncate">
                {t.building}: {buildingName[q.building]} ← {t.levelOf(q.targetLevel)}
              </span>
              <bdi className="shrink-0 whitespace-nowrap tabular-nums text-ice">{duration((Date.parse(q.finishesAt) - now) / 1000)}</bdi>
            </span>
            <span className="h-1 overflow-hidden rounded-full bg-background">
              <span className="block h-full bg-ice" style={{ inlineSize: `${qPct}%` }} />
            </span>
          </span>
        ) : (
          <span className="flex-1">
            {t.idle}. <span className="text-text-muted">{t.idleHint}</span>
          </span>
        )}
        <ChevronLeft className="size-4 shrink-0 text-text-muted" aria-hidden />
      </Link>

      {/* Front yard (lots 0-11) and back yard (lots 12-21) */}
      <div role="tablist" aria-label={t.yards} className="grid grid-cols-2 gap-2">
        {[t.frontYard, t.backYard].map((label, i) => (
          <button
            key={label}
            type="button"
            role="tab"
            aria-selected={yard === i}
            onClick={() => setYard(i as 0 | 1)}
            className={cn("min-h-11 rounded-xl border text-sm", yard === i ? "border-gold/60 bg-gold/10 font-semibold" : "border-border bg-surface text-text-muted")}
          >
            {label}
          </button>
        ))}
      </div>

      {/* The yard */}
      <section
        aria-label={t.title}
        className="relative isolate aspect-[4/5] w-full overflow-hidden rounded-2xl border border-border sm:aspect-[16/12]"
        style={{
          background:
            "radial-gradient(ellipse at 50% 45%, #2b3f57 0%, #1a2a3d 45%, #0e1824 80%), #0b111b",
        }}
      >
        {/* snowy ground diamond */}
        <div
          aria-hidden
          className="absolute left-1/2 top-[54%] aspect-square w-[82%]"
          style={{ transform: "translate(-50%,-50%) scaleY(0.6) rotate(45deg)" }}
        >
          <div className="size-full rounded-[2rem] border-2 border-white/10 bg-[#26394f] shadow-[inset_0_0_80px_rgba(137,199,228,0.18)]" />
        </div>
        {DECOR.map((d, i) => (
          <div
            key={i}
            aria-hidden
            className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${d.x}%`, top: `${d.y}%`, width: `${d.w}%` }}
          >
            <Art src={d.src} size={48} className="h-auto w-full opacity-90" />
          </div>
        ))}

        {(yard === 0 ? LOTS.map(([x, y], i) => [x, y, i] as const) : BACK_LOTS.map(([x, y], i) => [x, y, i + LOTS.length] as const)).map(([x, y, slot]) => {
          const o = m.bySlot.get(slot);
          const underway = q?.slot === slot;
          let state: PlotState = "empty";
          if (o) state = underway ? "building" : "occupied";
          else if (underway) state = "building";
          else if (!anythingOpen) state = "locked";
          const building = o?.building ?? (underway ? q?.building : undefined);
          const label = o
            ? t.lotLabel(buildingName[o.building], o.level)
            : underway && q
              ? `${buildingName[q.building]}، ${t.building}`
              : t.emptyLotLabel(slot + 1);
          return (
            <div
              key={slot}
              className={cn("absolute -translate-x-1/2 -translate-y-1/2", slot === 0 ? "w-[30%] sm:w-[21%]" : "w-[23%] sm:w-[16%]")}
              style={{ left: `${x}%`, top: `${y}%`, zIndex: Math.round(y) }}
            >
              <Plot
                art={building ? buildingArt[building] : "buildings/empty_plot"}
                label={label}
                level={o ? o.level : null}
                state={state}
                selected={selected === slot}
                ready={o ? m.canBuild(o) : slot === firstEmpty && canFoundSomething}
                onSelect={() => setSelected(slot)}
              />
            </div>
          );
        })}
      </section>

      {/* Built lot: contextual card above the nav */}
      {opened && selected !== null && (
        <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] z-30 px-3 lg:bottom-4 lg:ps-28">
          <div
            role="dialog"
            aria-label={buildingName[opened.building]}
            className="relative mx-auto flex max-w-xl gap-3 rounded-2xl border border-border-strong bg-surface/95 p-3 shadow-2xl backdrop-blur-xl"
          >
            <button
              type="button"
              onClick={() => setSelected(null)}
              aria-label={t.close}
              className="absolute top-1 end-1 flex size-11 items-center justify-center rounded-xl text-text-muted hover:text-text-primary"
            >
              <X className="size-4" aria-hidden />
            </button>
            <div className="flex w-24 shrink-0 items-center justify-center rounded-xl bg-background/60 p-1">
              <Art src={buildingArt[opened.building]} size={96} className="h-auto w-full" />
            </div>
            <div className="flex min-w-0 flex-1 flex-col gap-1.5 pe-8">
              <p className="text-base font-bold">{buildingName[opened.building]}</p>
              <p className="text-xs text-text-muted">{t.levelOf(opened.level)}</p>
              <p className="text-xs">{buildingEffect[opened.building] ?? opened.effect}</p>
              {m.blocker(opened) && opened.next && <p className="text-xs text-danger">{m.blocker(opened)}</p>}
              {!m.blocker(opened) && q && q.slot !== selected && <p className="text-xs text-text-muted">{t.queueBusy}</p>}
              <div className="mt-1 flex flex-wrap gap-2">
                {opened.next && !m.blocker(opened) && !q && (
                  <Button
                    variant="gold"
                    className="min-h-11 min-w-0 flex-1 whitespace-normal"
                    disabled={!m.canBuild(opened)}
                    onClick={() => build(selected)}
                  >
                    <Hammer aria-hidden /> {m.actionLabel(opened, selected)}
                  </Button>
                )}
                <Button asChild variant="secondary" className="min-h-11">
                  <Link href={`/play/building/${selected}`}>
                    <Info aria-hidden /> {t.details}
                  </Link>
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Empty lot: what can go here */}
      <Sheet
        open={selected !== null && !opened && q?.slot !== selected}
        onOpenChange={(open) => !open && setSelected(null)}
      >
        <SheetContent className="theme-noir">
          <SheetHeader>
            <SheetTitle>{t.pickTitle}</SheetTitle>
            <SheetDescription>{t.pickNote}</SheetDescription>
            {q && <p className="text-xs text-danger">{t.queueBusy}</p>}
          </SheetHeader>
          <ul className="flex flex-1 flex-col gap-2 overflow-y-auto p-5 pt-0">
            {m.unbuilt.length === 0 && <li className="text-sm text-text-muted">{t.allBuilt}</li>}
            {[...m.unbuilt]
              .sort((a, b) => Number(m.isLocked(a)) - Number(m.isLocked(b)))
              .map((o) => {
                const locked = m.isLocked(o);
                return (
                  <li
                    key={o.building}
                    className={cn("flex flex-col gap-2 rounded-xl border border-border bg-surface p-3", locked && "opacity-70")}
                  >
                    <div className="flex items-start gap-3">
                      <Art
                        src={buildingArt[o.building]}
                        size={56}
                        className={cn("rounded-lg bg-background/60", locked && "grayscale")}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{buildingName[o.building]}</p>
                        <p className="text-xs text-text-muted">{buildingAbout[o.building] ?? o.description}</p>
                        {locked && (
                          <p className="mt-1 text-xs text-danger">
                            {o.needsTech && o.tech
                              ? `${t.needs}: ${m.techName(o.tech)}`
                              : `${t.needs}: ${o.missing.map(requirementText).join("، ")}`}
                          </p>
                        )}
                      </div>
                    </div>
                    {o.next && (
                      <div className="flex items-center justify-between gap-2">
                        <CostLine cost={o.next.cost} seconds={o.next.buildSeconds} stock={m.stock} />
                        <Button
                          variant="gold"
                          className="min-h-11 shrink-0"
                          disabled={!m.canBuild(o) || selected === null}
                          onClick={async () => {
                            if (selected !== null && (await build(selected, o.building))) setSelected(null);
                          }}
                        >
                          {t.build}
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
          </ul>
        </SheetContent>
      </Sheet>
    </div>
  );
}
