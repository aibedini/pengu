"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowRight, Check, Hammer, Lock, TrendingUp } from "lucide-react";

import { getHideoutCatalog } from "@/lib/api";
import { buildingAbout, buildingEffect, buildingName, duration, gainText, safehouseText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { CostLine } from "@/components/play/cost-line";
import { buildingArt, requirementText, safehouseModel, useNow } from "@/components/play/safehouse-lib";
import { useHideout } from "@/components/play/use-hideout";

/** Handoff page 03: one building, what the next level adds and costs, and the upgrade. */
export default function BuildingPage() {
  const params = useParams<{ slot: string }>();
  const slot = Number(params.slot);
  const { hideout, fetchedAt, offset, error, busy, refetch, build } = useHideout();
  const clientNow = useNow();
  const now = clientNow + offset;
  const [maxLevel, setMaxLevel] = React.useState<Record<string, number>>({});

  React.useEffect(() => {
    getHideoutCatalog().then(
      (c) => setMaxLevel(Object.fromEntries(c.buildings.map((b) => [b.key, b.levels.length]))),
      () => undefined
    );
  }, []);

  const back = (
    <Link
      href="/play"
      aria-label={t.back}
      className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface/80 backdrop-blur hover:border-border-strong"
    >
      <ArrowRight className="size-5 ltr:rotate-180" aria-hidden />
    </Link>
  );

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
        <div className="aspect-[16/10] w-full animate-pulse rounded-2xl bg-surface" />
        <div className="h-24 animate-pulse rounded-2xl bg-surface" />
      </div>
    );
  }

  const m = safehouseModel(hideout, fetchedAt, clientNow, busy);
  const q = m.queue;
  const upgradingHere = q?.slot === slot;
  // A building being founded has no level yet but owns the lot already.
  const o = m.bySlot.get(slot) ?? (upgradingHere ? hideout.options.find((x) => x.building === q?.building) : undefined);

  if (!o) {
    return (
      <div className="flex flex-col gap-4 px-4 py-4">
        <div className="flex items-center gap-3">
          {back}
          <h1 className="text-xl font-bold">{t.emptyLot}</h1>
        </div>
        <p className="text-sm text-text-muted">{upgradingHere ? t.upgradingNow : t.emptyHere}</p>
      </div>
    );
  }

  const max = maxLevel[o.building];
  const next = o.next;
  const gains = Object.entries(o.gain ?? {});
  const techBlocked = o.needsTech && o.tech;
  const qPct = q
    ? Math.min(100, ((now - Date.parse(q.startedAt)) / (Date.parse(q.finishesAt) - Date.parse(q.startedAt))) * 100)
    : 0;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      {/* Hero */}
      <section
        className="relative flex aspect-[16/10] items-center justify-center overflow-hidden rounded-2xl border border-border"
        style={{ background: "radial-gradient(ellipse at 50% 60%, #33506d 0%, #1a2a3d 55%, #0b111b 100%)" }}
      >
        <div className="absolute top-3 start-3 z-10 flex items-center gap-2">{back}</div>
        <Art
          src={buildingArt[o.building]}
          size={96}
          alt={buildingName[o.building]}
          className="h-auto w-[55%] max-w-72 drop-shadow-[0_12px_18px_rgba(0,0,0,0.6)]"
        />
      </section>

      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold">{buildingName[o.building]}</h1>
        <p className="text-sm text-text-muted">{buildingAbout[o.building] ?? o.description}</p>
      </header>

      {/* Level */}
      <div className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
        <span className="shrink-0 text-sm font-semibold">
          <bdi>{t.levelOf(o.level, max)}</bdi>
        </span>
        <span
          className="h-2 flex-1 overflow-hidden rounded-full bg-background"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={max ?? o.level}
          aria-valuenow={o.level}
        >
          <span className="block h-full rounded-full bg-ice" style={{ inlineSize: max ? `${(o.level / max) * 100}%` : "0%" }} />
        </span>
      </div>

      {/* Effect now and next */}
      <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4" aria-labelledby="effect">
        <h2 id="effect" className="text-xs font-semibold text-text-muted">
          {t.whatItDoes}
        </h2>
        <p className="text-sm">{buildingEffect[o.building] ?? o.effect}</p>
        {next && (
          <div className="mt-1 flex flex-col gap-1 border-t border-border pt-2">
            <span className="text-xs text-text-muted">{t.nextAdds(next.level)}</span>
            {gains.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {gains.map(([k, v]) => (
                  <li key={k} className="flex items-center gap-2 text-sm font-semibold text-success">
                    <TrendingUp className="size-4" aria-hidden /> {gainText(k, v)}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs text-text-muted">{t.noNumber}</span>
            )}
          </div>
        )}
      </section>

      {/* Cost and prerequisites */}
      {next && !upgradingHere && (
        <section className="flex flex-col gap-2" aria-labelledby="cost">
          <h2 id="cost" className="text-xs font-semibold text-text-muted">
            {t.costOf(next.level)}
          </h2>
          <CostLine cost={next.cost} seconds={next.buildSeconds} stock={m.stock} />
          {(o.requires.length > 0 || o.tech) && o.level === 0 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label={t.prereqs}>
              {o.requires.map((r) => {
                const met = !o.missing.some((x) => x.building === r.building);
                return (
                  <li key={r.building} className={cn("flex items-center gap-1", met ? "text-success" : "text-danger")}>
                    {met ? <Check className="size-3.5" aria-hidden /> : <Lock className="size-3.5" aria-hidden />}
                    {requirementText(r)}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Action and its state */}
      <section className="flex flex-col gap-2" aria-live="polite">
        {upgradingHere && q ? (
          <div className="flex flex-col gap-2 rounded-xl border border-ice/40 bg-ice/10 p-4">
            <div className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-2">
                <Hammer className="size-4 text-ice" aria-hidden />
                {t.upgradingNow}: {t.levelOf(q.targetLevel)}
              </span>
              <bdi className="whitespace-nowrap tabular-nums text-ice">
                {Date.parse(q.finishesAt) > now ? duration((Date.parse(q.finishesAt) - now) / 1000) : "…"}
              </bdi>
            </div>
            <span className="h-1.5 overflow-hidden rounded-full bg-background">
              <span className="block h-full bg-ice" style={{ inlineSize: `${qPct}%` }} />
            </span>
          </div>
        ) : !next ? (
          <p className="rounded-xl border border-gold/40 bg-gold/10 p-4 text-sm text-gold">{t.maxed}</p>
        ) : techBlocked ? (
          <Notice text={t.needTech(m.techName(o.tech!))} href="/play/research" cta={t.goResearch} />
        ) : o.missing.length > 0 ? (
          <Notice text={`${t.needs}: ${o.missing.map(requirementText).join("، ")}`} />
        ) : o.needsHeadquarters ? (
          <Notice text={t.hqCap(next.level)} href="/play/building/0" cta={t.goHq} />
        ) : q ? (
          <Notice text={t.queueBusy} href="/play/queue" cta={t.seeQueue} />
        ) : (
          <>
            {!m.affordable(o) && <p className="text-xs text-danger">{t.short}</p>}
            <Button
              variant="gold"
              size="lg"
              className="min-h-12 w-full"
              disabled={!m.canBuild(o)}
              aria-busy={busy}
              onClick={() => build(slot)}
            >
              <Hammer aria-hidden /> {busy ? "…" : m.actionLabel(o, slot)}
            </Button>
          </>
        )}
      </section>
    </div>
  );
}

function Notice({ text, href, cta }: { text: string; href?: string; cta?: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
      <p className="flex items-start gap-2 text-sm">
        <Lock className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden />
        {text}
      </p>
      {href && cta && (
        <Button asChild variant="secondary" className="min-h-11">
          <Link href={href}>{cta}</Link>
        </Button>
      )}
    </div>
  );
}
