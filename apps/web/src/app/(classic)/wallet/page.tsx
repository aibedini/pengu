"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getWallet, requestWithdrawal, submitDeposit } from "@/lib/api";
import type { WalletResponse } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { CashCoin, formatCoins } from "@/components/game/cash-coin";
import { DepositStatus } from "@/components/game/deposit-status";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { VoucherCoin } from "@/components/game/voucher-coin";
import { WithdrawStatus } from "@/components/game/withdraw-status";
import { digitsOnly, faDigitsOf, ledgerReason, num } from "@/lib/fa";

const TX_HASH_RE = /^0x[a-fA-F0-9]{64}$/;

export default function WalletPage() {
  const router = useRouter();
  const [wallet, setWallet] = React.useState<WalletResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [txHash, setTxHash] = React.useState("");
  const [amount, setAmount] = React.useState("");
  const [busyDeposit, setBusyDeposit] = React.useState(false);
  const [busyWithdraw, setBusyWithdraw] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setWallet(await getWallet());
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "NETWORK")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  React.useEffect(() => {
    if (error?.status === 401) router.replace("/dev-login");
  }, [error, router]);

  async function onDeposit(e: React.FormEvent) {
    e.preventDefault();
    if (!TX_HASH_RE.test(txHash)) {
      toast.error("این کد تراکنش درست نیست", { description: "باید با 0x شروع بشه و ۶۴ تا حرف و عدد بعدش داشته باشه." });
      return;
    }
    setBusyDeposit(true);
    try {
      await submitDeposit(txHash);
      setTxHash("");
      toast.success("واریزت ثبت شد", {
        description: "اول چکش می‌کنیم، بعد سکه‌ها می‌شینه تو حسابت.",
      });
      refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "واریز ثبت نشد. دوباره امتحان کن.");
    } finally {
      setBusyDeposit(false);
    }
  }

  async function onWithdraw(e: React.FormEvent) {
    e.preventDefault();
    const coins = Number(amount);
    if (!Number.isInteger(coins) || coins < 100 || coins % 100 !== 0) {
      toast.error("مبلغ باید مضرب ۱۰۰ باشه", { description: "مثلاً ۱۰۰، ۵۰۰ یا ۱٬۰۰۰ سکه." });
      return;
    }
    setBusyWithdraw(true);
    try {
      await requestWithdrawal(coins);
      setAmount("");
      toast.success("درخواست برداشتت ثبت شد", {
        description: "تا وقتی بررسی بشه، این سکه‌ها کنار گذاشته می‌شن.",
      });
      refetch();
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        toast.error("سکه‌ت کافی نیست");
      } else {
        toast.error(
          err instanceof ApiError ? err.message : "برداشت ثبت نشد. دوباره امتحان کن."
        );
      }
    } finally {
      setBusyWithdraw(false);
    }
  }

  if (loading && !wallet) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={4} />
      </main>
    );
  }

  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState
          title="الان نمی‌تونیم حسابت رو نشون بدیم"
          message={error.message}
          onRetry={refetch}
        />
      </main>
    );
  }

  if (!wallet) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  const { balances } = wallet;

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tighter">کیف پول</h1>
        <p className="mt-0.5 text-xs text-text-muted">
          هر {num(wallet.coinsPerUsdt)} سکه = ۱ تتر
          {wallet.coinValueToman ? ` • هر سکه = ${num(wallet.coinValueToman)} تومن` : ""}
        </p>
      </header>

      {/* Balances */}
      <section className="grid grid-cols-2 gap-2">
        <Card className="flex flex-col gap-2 p-4">
          <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            سکه
          </span>
          <CashCoin amount={balances.cashCoins} size="lg" />
          {balances.reservedCashCoins > 0 && (
            <span className="text-[11px] tabular-nums text-text-muted">
              {formatCoins(balances.reservedCashCoins)} تا کنار گذاشته شده
            </span>
          )}
        </Card>
        <Card className="flex flex-col gap-2 p-4">
          <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            ژتون
            <Badge variant="outline">برداشت نمی‌شه</Badge>
          </span>
          <VoucherCoin amount={balances.voucherCoins} size="lg" />
        </Card>
      </section>

      {/* Deposit */}
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
          <ArrowDownToLine className="size-3.5" /> واریز
        </h2>
        <Card className="flex flex-col gap-3 p-4">
          <form onSubmit={onDeposit} className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <label htmlFor="deposit-tx" className="text-sm font-medium">
                کد تراکنش (هش)
              </label>
              <Input
                id="deposit-tx"
                placeholder="0x…"
                dir="ltr"
                value={txHash}
                onChange={(e) => setTxHash(e.target.value.trim())}
                className="font-mono"
                spellCheck={false}
                required
              />
              <p className="text-xs text-text-muted">
                فقط روی شبکه‌ی BNB Smart Chain. اول چکش می‌کنیم، بعد سکه‌ها می‌شینه تو حسابت.
              </p>
            </div>
            <Button
              type="submit"
              variant="secondary"
              disabled={busyDeposit || !TX_HASH_RE.test(txHash)}
            >
              {busyDeposit ? "داریم ثبت می‌کنیم…" : "ثبت واریز"}
            </Button>
          </form>
        </Card>
        {wallet.deposits.length > 0 && (
          <div className="flex flex-col gap-2">
            {wallet.deposits.map((d) => (
              <DepositStatus key={d.id} deposit={d} />
            ))}
          </div>
        )}
      </section>

      <Separator />

      {/* Withdraw */}
      <section className="flex flex-col gap-3">
        <h2 className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
          <ArrowUpFromLine className="size-3.5" /> برداشت
        </h2>
        <Card className="flex flex-col gap-3 p-4">
          <form onSubmit={onWithdraw} className="flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <label htmlFor="withdraw-amount" className="text-sm font-medium">
                چند سکه؟
              </label>
              <Input
                id="withdraw-amount"
                inputMode="numeric"
                placeholder="۱۰۰۰"
                value={amount}
                onChange={(e) => setAmount(digitsOnly(e.target.value))}
                required
              />
              <p className="text-xs text-text-muted">
                مضرب ۱۰۰ • کارمزد {faDigitsOf(wallet.withdrawalFeeUsdt)} تتر • فقط سکه برداشت می‌شه، ژتون نه.
              </p>
            </div>
            <Button type="submit" variant="secondary" disabled={busyWithdraw || !amount}>
              {busyWithdraw ? "داریم ثبت می‌کنیم…" : "درخواست برداشت"}
            </Button>
          </form>
        </Card>
        {wallet.withdrawals.length > 0 && (
          <div className="flex flex-col gap-2">
            {wallet.withdrawals.map((w) => (
              <WithdrawStatus key={w.id} withdrawal={w} />
            ))}
          </div>
        )}
      </section>

      <Separator />

      {/* Ledger */}
      <section className="flex flex-col gap-3">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
          تراکنش‌های اخیر
        </h2>
        {wallet.entries.length === 0 ? (
          <EmptyState
            title="هنوز تراکنشی نداری"
            description="واریز، برداشت و سکه‌های دعوا اینجا نشون داده می‌شه."
          />
        ) : (
          <Card className="flex flex-col divide-y divide-border p-0">
            {wallet.entries.map((entry) => (
              <div key={entry.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{ledgerReason(entry.reason)}</p>
                  <p className="text-xs tabular-nums text-text-muted">
                    {new Date(entry.createdAt).toLocaleDateString("fa-IR", {
                      month: "long",
                      day: "numeric",
                    })}
                  </p>
                </div>
                <span
                  className={cn(
                    "shrink-0 font-display text-sm font-semibold tabular-nums",
                    entry.amount >= 0 ? "text-success" : "text-combat"
                  )}
                >
                  {"\u2066"}{entry.amount > 0 ? "+" : ""}
                  {formatCoins(entry.amount)}{"\u2069"}{" "}
                  <span className="text-xs font-normal text-text-muted">
                    {entry.currency === "CASH_COINS" ? "سکه" : "ژتون"}
                  </span>
                </span>
              </div>
            ))}
          </Card>
        )}
      </section>
    </main>
  );
}
