"use client";

import * as React from "react";
import Link from "next/link";
import { Ban, Check, Crown } from "lucide-react";
import { toast } from "sonner";

import { ApiError, buyVip, getVip } from "@/lib/api";
import type { Currency, VipResponse } from "@/lib/types";
import { dateFa, vipText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

export default function VipPage() {
  const shell = useShell();
  const [data, setData] = React.useState<VipResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getVip().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const buy = async (currency: Currency) => {
    setBusy(true);
    try {
      await buyVip(currency);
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
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      {!data ? (
        <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : (
        <>
          <section className="flex flex-col gap-3 rounded-2xl border border-cash-coin/40 bg-cash-coin/5 p-4">
            <p className="flex items-center gap-2 font-bold">
              <Crown className="size-5 text-cash-coin" aria-hidden />
              {data.active && data.until ? t.active(dateFa(data.until)) : t.inactive}
            </p>
            <ul className="flex flex-col gap-1 text-sm">
              {t.perks(data.speedupPercent).map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <Check className="size-4 shrink-0 text-success" aria-hidden /> {p}
                </li>
              ))}
            </ul>
            <p className="text-sm font-semibold">{t.price(data.price, data.days)}</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="gold" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("CASH_COINS")}>
                {data.active ? t.extend : t.buyCoins}
              </Button>
              <Button variant="secondary" className="min-h-11 flex-1" disabled={busy} onClick={() => buy("VOUCHER_COINS")}>
                {t.buyVouchers}
              </Button>
            </div>
            {data.active && (
              <Button asChild variant="secondary" className="min-h-11">
                <Link href="/play/style">{t.style}</Link>
              </Button>
            )}
          </section>
          <p className="flex items-start gap-2 rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">
            <Ban className="mt-0.5 size-4 shrink-0" aria-hidden /> {t.never}
          </p>
        </>
      )}
    </div>
  );
}
