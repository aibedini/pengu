"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FastForward, Hammer, PartyPopper } from "lucide-react";
import { toast } from "sonner";

import { ApiError, buySpeedup, getSpeedupQuote } from "@/lib/api";
import type { Currency, SpeedupQuote } from "@/lib/types";
import { buildingName, clockFa, duration, safehouseText as t, speedupText as st } from "@/lib/fa";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { CostLine } from "@/components/play/cost-line";
import { buildingArt, useNow } from "@/components/play/safehouse-lib";
import { useHideout } from "@/components/play/use-hideout";

/** Handoff page 04: the one running construction, on server time. */
export default function QueuePage() {
  const { hideout, offset, error, refetch } = useHideout();
  const now = useNow() + offset;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-center gap-3">
        <Link
          href="/play"
          aria-label={t.back}
          className="flex size-11 shrink-0 items-center justify-center rounded-xl border border-border bg-surface hover:border-border-strong"
        >
          <ArrowRight className="size-5 ltr:rotate-180" aria-hidden />
        </Link>
        <h1 className="text-xl font-bold">{t.queueTitle}</h1>
      </header>

      {error && !hideout ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : !hideout ? (
        <div className="h-48 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : !hideout.queue ? (
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed border-border px-4 py-10 text-center">
          <Art src="buildings/empty_plot" size={96} />
          <p className="text-sm">{t.idle}.</p>
          <Button asChild variant="gold" className="min-h-11">
            <Link href="/play">
              <Hammer aria-hidden /> {t.idleCta}
            </Link>
          </Button>
        </div>
      ) : (
        (() => {
          const q = hideout.queue;
          const start = Date.parse(q.startedAt);
          const end = Date.parse(q.finishesAt);
          const done = now >= end;
          const pct = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
          return (
            <section className="flex flex-col gap-4 rounded-2xl border border-ice/40 bg-surface p-4" aria-live="polite">
              <div className="flex items-center gap-4">
                <div className="flex w-28 shrink-0 items-center justify-center rounded-xl bg-background/60 p-1">
                  <Art src={buildingArt[q.building]} size={96} className="h-auto w-full" />
                </div>
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-lg font-bold">{buildingName[q.building]}</p>
                  <p className="text-sm text-text-muted">← {t.levelOf(q.targetLevel)}</p>
                </div>
              </div>

              {done ? (
                <p className="flex items-center gap-2 text-sm font-semibold text-success">
                  <PartyPopper className="size-4" aria-hidden /> {t.done}
                </p>
              ) : (
                <p className="flex items-baseline justify-between">
                  <span className="text-xs text-text-muted">{t.left}</span>
                  <bdi className="text-xl font-bold tabular-nums text-ice">{duration((end - now) / 1000)}</bdi>
                </p>
              )}
              <div
                className="h-2 overflow-hidden rounded-full bg-background"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
              >
                <div className="h-full rounded-full bg-ice transition-[inline-size]" style={{ inlineSize: `${pct}%` }} />
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-background/50 p-2">
                  <dt className="text-text-muted">{t.startedAt}</dt>
                  <dd className="font-semibold tabular-nums">{clockFa(q.startedAt)}</dd>
                </div>
                <div className="rounded-lg bg-background/50 p-2">
                  <dt className="text-text-muted">{t.endsAt}</dt>
                  <dd className="font-semibold tabular-nums">{clockFa(q.finishesAt)}</dd>
                </div>
              </dl>
              {!done && <SpeedupBox finishesAt={q.finishesAt} onDone={refetch} />}
              <div className="flex flex-col gap-1">
                <span className="text-xs text-text-muted">{t.paid}</span>
                <CostLine cost={q.cost} stock={() => Infinity} />
              </div>
            </section>
          );
        })()
      )}
      <p className="text-xs text-text-muted">{t.queueRule}</p>
    </div>
  );
}

/** Pay coins to finish the running build now. Time only, never power. */
function SpeedupBox({ finishesAt, onDone }: { finishesAt: string; onDone: () => void }) {
  const [quote, setQuote] = React.useState<SpeedupQuote | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    getSpeedupQuote().then(setQuote, () => undefined);
  }, [finishesAt]);
  if (!quote?.build) return null;
  const buy = async (currency: Currency) => {
    setBusy(true);
    try {
      await buySpeedup(currency, quote.price);
      toast.success(st.done);
      onDone();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : st.failed);
      getSpeedupQuote().then(setQuote, () => undefined);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-cash-coin/40 bg-cash-coin/5 p-3">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <FastForward className="size-4 text-cash-coin" aria-hidden /> {st.title}
        {quote.vip && <span className="rounded-full bg-cash-coin/20 px-2 py-0.5 text-xs">{st.vip}</span>}
      </p>
      <p className="text-xs text-text-muted">{st.about(quote.price)}</p>
      <div className="flex gap-2">
        <Button variant="gold" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("CASH_COINS")}>
          {st.coins}
        </Button>
        <Button variant="secondary" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("VOUCHER_COINS")}>
          {st.vouchers}
        </Button>
      </div>
    </div>
  );
}
