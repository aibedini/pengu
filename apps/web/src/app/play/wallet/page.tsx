"use client";

import * as React from "react";
import { ArrowDownLeft, ArrowUpRight, Lock } from "lucide-react";

import { getWallet } from "@/lib/api";
import type { LedgerEntry, WalletResponse } from "@/lib/types";
import { dateTimeFa, ledgerReason, num, signed, walletText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

type Filter = "all" | "CASH_COINS" | "VOUCHER_COINS";

function Balance({ art, name, value, note, tag, children }: { art: string; name: string; value: number | null; note: string; tag?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3">
      <div className="flex items-center gap-2">
        <Art src={art} size={28} />
        <span className="flex-1 text-sm font-semibold">{name}</span>
        {tag && <span className="rounded bg-gold px-1.5 text-[10px] font-semibold text-on-gold">{tag}</span>}
      </div>
      <p className="text-2xl font-bold tabular-nums">
        <bdi>{value === null ? "—" : num(value)}</bdi>
      </p>
      <p className="text-[11px] text-text-muted">{note}</p>
      {children}
    </div>
  );
}

function Entry({ e, test }: { e: LedgerEntry; test: boolean }) {
  const coin = e.currency === "CASH_COINS";
  const In = e.amount >= 0;
  return (
    <li className="flex min-h-14 items-center gap-3 px-3 py-2">
      <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", In ? "bg-success/15 text-success" : "bg-combat/15 text-combat")}>
        {In ? <ArrowDownLeft className="size-4" aria-hidden /> : <ArrowUpRight className="size-4" aria-hidden />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">{ledgerReason(e.reason)}</p>
        <p className="text-[11px] text-text-muted">{dateTimeFa(e.createdAt)}</p>
      </div>
      <span className={cn("flex items-center gap-1 text-sm font-bold tabular-nums", In ? "text-success" : "text-combat")}>
        <bdi>{signed(e.amount)}</bdi>
        <Art src={coin ? "resources/coin" : "resources/voucher"} size={16} />
        {coin && test && <span className="rounded bg-gold px-1 text-[9px] font-semibold text-on-gold">{t.testTag}</span>}
      </span>
    </li>
  );
}

/** Handoff 28: read-only balances and activity. Money moves only through the server ledger; nothing here moves it. */
export default function PlayWallet() {
  const shell = useShell();
  const [wallet, setWallet] = React.useState<WalletResponse | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>("all");

  const load = React.useCallback(() => {
    setFailed(false);
    getWallet().then(setWallet, () => setFailed(true));
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  const test = shell.home?.fakeMoneyMode !== false;
  const fish = shell.hideout?.goods.find((g) => g.key === "fish")?.amount ?? null;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.back} title={t.title} sub={t.sub} />
      {test && <p className="rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm">{t.test}</p>}

      {failed ? (
        <ErrorState message={t.unavailable} onRetry={load} />
      ) : !wallet ? (
        <LoadingState rows={5} />
      ) : (
        <>
          <section className="grid gap-2 sm:grid-cols-3">
            <Balance art="resources/fish" name={t.fish} value={fish} note={t.fishNote} />
            <Balance art="resources/coin" name={t.coins} value={wallet.balances.cashCoins} note={t.coinsNote} tag={test ? t.testTag : undefined}>
              {wallet.balances.reservedCashCoins > 0 && (
                <p className="flex items-center gap-1 text-[11px] text-gold">
                  <Lock className="size-3" aria-hidden /> {t.reserved(wallet.balances.reservedCashCoins)}
                </p>
              )}
            </Balance>
            <Balance art="resources/voucher" name={t.vouchers} value={wallet.balances.voucherCoins} note={t.vouchersNote} />
          </section>

          <section aria-labelledby="act-h" className="flex flex-col gap-2">
            <h2 id="act-h" className="text-sm font-bold">
              {t.activity}
            </h2>
            <p className="text-xs text-text-muted">{t.activitySub}</p>
            <div role="tablist" aria-label={t.activity} className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
              {(
                [
                  ["all", t.all],
                  ["CASH_COINS", t.coinsOnly],
                  ["VOUCHER_COINS", t.vouchersOnly],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  role="tab"
                  type="button"
                  aria-selected={filter === k}
                  onClick={() => setFilter(k)}
                  className={cn("min-h-11 rounded-lg text-sm font-semibold", filter === k ? "bg-gold text-on-gold" : "text-text-muted hover:text-text-primary")}
                >
                  {label}
                </button>
              ))}
            </div>
            {(() => {
              const list = wallet.entries.filter((e) => filter === "all" || e.currency === filter);
              return list.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-text-muted">{t.empty}</p>
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
                  {list.map((e) => (
                    <Entry key={e.id} e={e} test={test} />
                  ))}
                </ul>
              );
            })()}
          </section>
        </>
      )}
    </div>
  );
}
