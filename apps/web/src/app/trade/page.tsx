"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeftRight, Fish, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, buyOffer, cancelOffer, createOffer, getHideout, getTradeBook } from "@/lib/api";
import type { Hideout, RacketKey, TradeBook, TradeOffer } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { compact, goodMeta } from "@/components/game/goods";

const goods: RacketKey[] = ["ice", "pearls", "contraband", "arms"];

function isGood(v: string | null): v is RacketKey {
  return v !== null && (goods as string[]).includes(v);
}

function TradeInner() {
  const router = useRouter();
  const params = useSearchParams();
  const good: RacketKey = isGood(params.get("good")) ? (params.get("good") as RacketKey) : "ice";
  const [book, setBook] = React.useState<TradeBook | null>(null);
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [buying, setBuying] = React.useState<TradeOffer | null>(null);
  const [buyQty, setBuyQty] = React.useState("");
  const [sellQty, setSellQty] = React.useState("");
  const [sellPrice, setSellPrice] = React.useState("");

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, h] = await Promise.all([getTradeBook(good), getHideout()]);
      setBook(b);
      setHideout(h);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the market."));
    } finally {
      setLoading(false);
    }
  }, [good, router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  const have = (key: string) => hideout?.goods.find((g) => g.key === key)?.amount ?? 0;
  const fish = have("fish");
  const meta = goodMeta[good];

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await refetch();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Something went wrong");
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openBuy(o: TradeOffer) {
    setBuying(o);
    setBuyQty(String(Math.max(1, Math.min(o.quantityLeft, Math.floor(fish / o.priceFish)))));
  }

  async function confirmBuy() {
    if (!buying) return;
    const qty = Number(buyQty);
    const ok = await run(() => buyOffer(buying.id, qty), `Bought ${compact(qty)} ${meta.label.toLowerCase()}`);
    if (ok) setBuying(null);
  }

  async function sell(e: React.FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => createOffer(good, Number(sellQty), Number(sellPrice)),
      `${compact(Number(sellQty))} ${meta.label.toLowerCase()} listed`
    );
    if (ok) {
      setSellQty("");
      setSellPrice("");
    }
  }

  if (loading && !book) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  if (error || !book || !hideout) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const buyTotal = buying ? Number(buyQty || 0) * buying.priceFish : 0;
  const sellValid = Number(sellQty) > 0 && Number(sellQty) <= have(good) && Number(sellPrice) > 0;
  const myOpen = book.mine.filter((o) => o.status === "OPEN");

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">GOODS MARKET</h1>
          <p className="text-xs text-text-muted">
            Families trade goods for fish · {book.feePct}% fee on every sale
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/hideout">
            <Warehouse /> Hideout
          </Link>
        </Button>
      </header>

      <Tabs value={good} onValueChange={(v) => router.replace(`/trade?good=${v}`, { scroll: false })}>
        <TabsList className="w-full">
          {goods.map((g) => {
            const Icon = goodMeta[g].icon;
            return (
              <TabsTrigger key={g} value={g} className="flex-1">
                <Icon className="size-3.5" /> {goodMeta[g].label}
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      <p className="-mt-1 flex items-center gap-3 text-[11px] tabular-nums text-text-muted">
        <span className="inline-flex items-center gap-1">
          <Fish className="size-3" /> {compact(fish)} fish
        </span>
        <span className="inline-flex items-center gap-1">
          <meta.icon className="size-3" /> {compact(have(good))} {meta.label.toLowerCase()}
        </span>
      </p>

      {/* Order book */}
      <section aria-label="Offers" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Cheapest first</span>
        {book.offers.length === 0 ? (
          <EmptyState icon={ArrowLeftRight} title={`No ${meta.label.toLowerCase()} for sale`} description="List some of your own below." />
        ) : (
          book.offers.map((o) => (
            <Card key={o.id} className="flex items-center gap-3 p-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
                <meta.icon className="size-4" strokeWidth={1.5} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold tabular-nums">
                  {compact(o.quantityLeft)} × {o.priceFish} fish
                </p>
                <p className="truncate text-[11px] text-text-muted">{o.mine ? "Your offer" : `from ${o.seller}`}</p>
              </div>
              {o.mine ? (
                <Badge>Yours</Badge>
              ) : (
                <Button size="sm" variant="secondary" disabled={busy || fish < o.priceFish} onClick={() => openBuy(o)}>
                  Buy
                </Button>
              )}
            </Card>
          ))
        )}
      </section>

      {/* Sell */}
      <Card className="flex flex-col gap-3 p-4">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
          Sell {meta.label.toLowerCase()}
        </span>
        <form onSubmit={sell} className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-2">
            <div className="flex flex-col gap-1">
              <label htmlFor="sell-qty" className="text-sm font-medium">
                Quantity
              </label>
              <Input id="sell-qty" inputMode="numeric" placeholder={String(Math.min(100, have(good)))} value={sellQty} onChange={(e) => setSellQty(e.target.value.replace(/\D/g, ""))} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="sell-price" className="text-sm font-medium">
                Fish each
              </label>
              <Input id="sell-price" inputMode="numeric" placeholder="3" value={sellPrice} onChange={(e) => setSellPrice(e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>
          <p className="text-[11px] text-text-muted">
            The goods leave your hideout now and come back if you cancel. Up to 5 open offers.
            {sellValid && ` You get ${compact(Math.floor((Number(sellQty) * Number(sellPrice) * (100 - book.feePct)) / 100))} fish if it all sells.`}
          </p>
          <Button type="submit" disabled={!sellValid || busy || myOpen.length >= 5}>
            List for sale
          </Button>
        </form>
      </Card>

      {/* Mine */}
      {book.mine.length > 0 && (
        <section aria-label="Your offers" className="flex flex-col gap-2">
          <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Your offers</span>
          {book.mine.map((o) => {
            const m = goodMeta[o.good];
            return (
              <Card key={o.id} className="flex items-center gap-3 p-3">
                <m.icon className="size-4 shrink-0 text-text-muted" strokeWidth={1.5} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm tabular-nums">
                    {compact(o.quantityTotal - o.quantityLeft)}/{compact(o.quantityTotal)} sold · {o.priceFish} fish each
                  </p>
                </div>
                {o.status === "OPEN" ? (
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => cancelOffer(o.id), "Offer cancelled, goods returned")}>
                    Cancel
                  </Button>
                ) : (
                  <Badge variant={o.status === "FILLED" ? "success" : "default"}>{o.status === "FILLED" ? "Sold out" : "Cancelled"}</Badge>
                )}
              </Card>
            );
          })}
        </section>
      )}

      <Sheet open={buying !== null} onOpenChange={(open) => !open && setBuying(null)}>
        <SheetContent>
          {buying && (
            <>
              <SheetHeader>
                <SheetTitle>
                  Buy {meta.label.toLowerCase()} from {buying.seller}
                </SheetTitle>
                <SheetDescription>
                  {compact(buying.quantityLeft)} left at {buying.priceFish} fish each.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-3 p-5 pt-0">
                <label htmlFor="buy-qty" className="text-sm font-medium">
                  Quantity
                </label>
                <Input id="buy-qty" inputMode="numeric" value={buyQty} onChange={(e) => setBuyQty(e.target.value.replace(/\D/g, ""))} />
                <p className={buyTotal > fish ? "text-xs text-danger" : "text-xs text-text-muted"}>
                  Total {compact(buyTotal)} fish · you have {compact(fish)}
                </p>
                <Button
                  disabled={busy || Number(buyQty) <= 0 || Number(buyQty) > buying.quantityLeft || buyTotal > fish}
                  onClick={confirmBuy}
                >
                  Buy for {compact(buyTotal)} fish
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}

export default function TradePage() {
  return (
    <Suspense
      fallback={
        <main className="flex flex-1 flex-col gap-4 px-4 py-6">
          <LoadingState rows={5} />
        </main>
      }
    >
      <TradeInner />
    </Suspense>
  );
}
