"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PackageOpen } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getCatalog, getWallet, purchase } from "@/lib/api";
import type { Balances, MarketCatalog, MarketItem } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { CashCoin } from "@/components/game/cash-coin";
import { EmptyState } from "@/components/game/empty-state";
import { EquipmentCard } from "@/components/game/equipment-card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { VoucherCoin } from "@/components/game/voucher-coin";
import { WalletBalance } from "@/components/game/wallet-balance";
import { faDigitsOf, itemEffect, itemName } from "@/lib/fa";

function formatHms(totalSeconds: number) {
  const total = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return faDigitsOf(`${pad(h)}:${pad(m)}:${pad(s)}`);
}

export default function MarketPage() {
  const router = useRouter();
  const [catalog, setCatalog] = React.useState<MarketCatalog | null>(null);
  const [balances, setBalances] = React.useState<Balances | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [selected, setSelected] = React.useState<MarketItem | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [refreshLeft, setRefreshLeft] = React.useState<number | null>(null);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const cat = await getCatalog();
      setCatalog(cat);
      // balances header is best-effort — wallet route may lag behind
      try {
        const wallet = await getWallet();
        setBalances(wallet.balances);
      } catch {
        // hidden until a purchase returns fresh balances
      }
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

  // market refresh countdown, ticking from refreshesAt
  React.useEffect(() => {
    if (!catalog) return;
    const deadline = new Date(catalog.refreshesAt).getTime();
    const tick = () =>
      setRefreshLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    const frame = requestAnimationFrame(tick);
    const id = setInterval(tick, 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [catalog]);

  async function buy(item: MarketItem) {
    setBusy(true);
    try {
      const result = await purchase(item.itemId, item.currency);
      setBalances(result.balances);
      setSelected(null);
      toast.success(`${itemName(result.item.name)} مال تو شد!`, {
        description: "تو وسایلته. قبل از قفل شدن بپوشش.",
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 402) {
        toast.error("پولت کافی نیست", {
          description:
            item.currency === "CASH_COINS"
              ? "سکه‌ت کمه."
              : "ژتونت کمه.",
        });
      } else {
        toast.error(err instanceof ApiError ? err.message : "خرید انجام نشد. دوباره امتحان کن.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading && !catalog) {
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
          title="فروشگاه هنوز باز نشده"
          message={error.message}
          onRetry={refetch}
        />
      </main>
    );
  }

  if (!catalog) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">فروشگاه</h1>
          <p className="mt-0.5 text-xs tabular-nums text-text-muted">
            {refreshLeft !== null
              ? `جنس تازه تا ${formatHms(refreshLeft)} دیگه میاد`
              : "نصفه‌شب جنس تازه میاد"}
          </p>
        </div>
        {balances && <WalletBalance balances={balances} compact />}
      </header>

      {catalog.items.length === 0 ? (
        <EmptyState
          icon={PackageOpen}
          title="قفسه‌ها خالیه"
          description="ساعت دوازده شب جنس تازه میاد."
        />
      ) : (
        <div className="flex flex-col gap-2">
          {catalog.items.map((item) => (
            <button
              key={item.id}
              onClick={() => setSelected(item)}
              className="text-start transition-all duration-200 ease-out-expo active:scale-[0.98]"
            >
              <EquipmentCard item={item} price={item.price} currency={item.currency} />
            </button>
          ))}
        </div>
      )}

      <Sheet open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
        <SheetContent>
          {selected && (
            <>
              <SheetHeader>
                <SheetTitle>{itemName(selected.name)}</SheetTitle>
                <SheetDescription>
                  {selected.comparison
                    ? "عددها نشون می‌ده نسبت به وسیله‌ی الانت چی عوض می‌شه."
                    : "الان چیزی جای این وسیله نپوشیدی که باهاش مقایسه بشه."}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 pt-0">
                <EquipmentCard
                  item={selected}
                  comparison={selected.comparison}
                />
                {itemEffect(selected.name, selected.effect) && (
                  <p className="text-sm leading-relaxed text-text-muted">
                    {itemEffect(selected.name, selected.effect)}
                  </p>
                )}
                <Button
                  size="lg"
                  disabled={busy}
                  onClick={() => buy(selected)}
                >
                  {busy ? (
                    "داریم می‌خریم…"
                  ) : (
                    <>
                      بخرش با{" "}
                      {selected.currency === "CASH_COINS" ? (
                        <CashCoin amount={selected.price} size="sm" />
                      ) : (
                        <VoucherCoin amount={selected.price} size="sm" />
                      )}
                    </>
                  )}
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
