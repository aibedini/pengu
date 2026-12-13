"use client";

import * as React from "react";
import { Check, Crown, Gift, Lock, Ticket } from "lucide-react";
import { toast } from "sonner";

import { ApiError, buyPassPremium, claimPass, getPass } from "@/lib/api";
import type { Currency, PassResponse, PassReward } from "@/lib/types";
import { dateFa, num, passText as t, styleText } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

function rewardText(r: PassReward): string {
  const parts: string[] = [];
  if (r.fish) parts.push(t.fish(r.fish));
  for (const [k, v] of Object.entries(r.goods ?? {})) parts.push(`${num(v ?? 0)} ${t.goods[k] ?? k}`);
  if (r.cosmetic) parts.push(styleText.names[r.cosmetic] ?? r.cosmetic);
  return parts.join(" + ");
}

export default function PassPage() {
  const shell = useShell();
  const [data, setData] = React.useState<PassResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getPass().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimPass();
      toast.success(t.claimed(r.goods.fish ?? 0, r.cosmetics.length));
      shell.refresh();
      void load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };
  const buy = async (currency: Currency) => {
    setBusy(true);
    try {
      await buyPassPremium(currency);
      toast.success(t.bought);
      shell.refresh();
      void load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-4 px-4 py-4">
        <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
        <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      </div>
    );
  }

  const inTier = data.tier >= data.maxTier ? data.perTier : data.points % data.perTier;
  const canClaim = data.tier > data.claimedFree || (data.premium && data.tier > data.claimedPremium);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      <section className="flex flex-col gap-2 rounded-2xl border border-gold/40 bg-gold/5 p-4" aria-live="polite">
        <p className="flex items-center gap-2 font-bold">
          <Ticket className="size-4 text-gold" aria-hidden /> {t.progress(data.points, data.tier, data.maxTier)}
        </p>
        <div
          className="h-2 overflow-hidden rounded-full bg-background"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={data.perTier}
          aria-valuenow={inTier}
        >
          <div className="h-full rounded-full bg-gold" style={{ inlineSize: `${(inTier / data.perTier) * 100}%` }} />
        </div>
        <p className="text-xs text-text-muted">
          {t.today(data.todayPoints, data.dailyCap)} • {t.ends(dateFa(data.endsOn))}
        </p>
        {canClaim && (
          <Button variant="gold" className="min-h-11" disabled={busy} onClick={claim}>
            <Gift aria-hidden /> {t.claim}
          </Button>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl border border-legendary/40 bg-surface p-4">
        <p className="flex items-center gap-2 font-bold">
          <Crown className="size-4 text-legendary" aria-hidden /> {t.gold}
        </p>
        {data.premium ? (
          <p className="text-sm text-success">{t.haveGold}</p>
        ) : (
          <>
            <p className="text-sm text-text-muted">{t.goldAbout(data.price)}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="gold" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("CASH_COINS")}>
                {t.buyCoins(data.price)}
              </Button>
              <Button variant="secondary" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("VOUCHER_COINS")}>
                {t.buyVouchers(data.price)}
              </Button>
            </div>
          </>
        )}
      </section>

      <ol className="flex flex-col gap-2">
        {data.tiers.map((tier) => {
          const reached = data.tier >= tier.tier;
          const gotFree = data.claimedFree >= tier.tier;
          const gotGold = data.premium && data.claimedPremium >= tier.tier;
          return (
            <li
              key={tier.tier}
              className={cn(
                "flex items-center gap-3 rounded-xl border px-3 py-2",
                reached ? "border-gold/40 bg-gold/5" : "border-border bg-surface"
              )}
            >
              <span
                className={cn(
                  "flex size-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold tabular-nums",
                  reached ? "bg-gold text-background" : "bg-surface-elevated text-text-muted"
                )}
              >
                {num(tier.tier)}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                <span>
                  <span className="text-xs text-text-muted">{t.free}: </span>
                  {rewardText(tier.free)}
                </span>
                {tier.premium && (
                  <span className={cn(!data.premium && "opacity-60")}>
                    <span className="text-xs text-legendary">{t.gold}: </span>
                    {rewardText(tier.premium)}
                  </span>
                )}
              </div>
              <span className="shrink-0 text-xs">
                {!reached ? (
                  <Lock className="size-4 text-text-muted" aria-label={t.locked} />
                ) : gotFree && (!tier.premium || !data.premium || gotGold) ? (
                  <Check className="size-4 text-success" aria-label={t.got} />
                ) : (
                  <span className="text-gold">{t.ready}</span>
                )}
              </span>
            </li>
          );
        })}
      </ol>

      <section className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3 text-sm">
        <p className="font-semibold">{t.earnTitle}</p>
        <p className="text-xs text-text-muted">{t.night(data.nightPoints)}</p>
        <ul className="grid grid-cols-2 gap-1 text-xs text-text-muted">
          {Object.entries(data.earn)
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => (
              <li key={k}>
                {t.earn[k] ?? k}: {num(v)}
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}
