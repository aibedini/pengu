"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, Moon, Package, Store, Trash2, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, buyOffer, cancelOffer, createOffer, getTradeBook } from "@/lib/api";
import type { GoodKey, RacketKey, TradeBook, TradeOffer } from "@/lib/types";
import { ago, goodName, marketText as t, num, short } from "@/lib/fa";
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
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { goodArt } from "@/components/play/hud";
import { useShell } from "@/components/play/shell-data";
import { Stepper } from "@/components/play/stepper";

const GOODS: RacketKey[] = ["ice", "pearls", "contraband", "arms"];
const TABS = ["buy", "sell", "mine", "storage"] as const;
type Tab = (typeof TABS)[number];
/** Server limits (apps/api/internal/hideout/trade.go). */
const MAX_OFFERS = 5;
const MAX_PRICE = 1000;
const MAX_QTY = 100_000;

function MarketInner() {
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "buy";
  const good: RacketKey = (GOODS as string[]).includes(params.get("good") ?? "")
    ? (params.get("good") as RacketKey)
    : (shell.hideout?.district.racket ?? "ice");

  const setParam = (k: string, v: string) => {
    const q = new URLSearchParams(params.toString());
    q.set(k, v);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };

  const [book, setBook] = React.useState<TradeBook | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(async () => {
    setError(null);
    try {
      setBook(await getTradeBook(good));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.failed);
    }
  }, [good]);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  const have = (k: GoodKey) => shell.hideout?.goods.find((g) => g.key === k)?.amount ?? 0;
  const after = async () => {
    shell.refresh();
    await load();
  };
  const mineOpen = book?.mine.filter((o) => o.status === "OPEN") ?? [];

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <Store className="size-7 text-gold" aria-hidden />
          <div>
            <h1 className="text-xl font-bold">{t.title}</h1>
            <p className="text-xs text-text-muted">{t.sub}</p>
          </div>
        </div>
      </header>

      <div role="tablist" aria-label={t.title} className="grid grid-cols-4 gap-1 rounded-xl border border-border bg-surface p-1">
        {TABS.map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setParam("tab", k)}
            className={cn(
              "min-h-11 rounded-lg px-1 text-xs font-semibold",
              tab === k ? "bg-gold text-on-gold" : "text-text-muted hover:text-text-primary"
            )}
          >
            {t.tabs[k]}
            {k === "mine" && mineOpen.length > 0 && <bdi> ({num(mineOpen.length)})</bdi>}
          </button>
        ))}
      </div>

      {tab !== "storage" && (
        <div role="radiogroup" aria-label={t.goodsFilter} className="grid grid-cols-4 gap-2">
          {GOODS.map((g) => (
            <button
              key={g}
              type="button"
              role="radio"
              aria-checked={good === g}
              onClick={() => setParam("good", g)}
              className={cn(
                "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-xl border text-[11px]",
                good === g ? "border-ice bg-ice/10 text-text-primary" : "border-border bg-surface text-text-muted"
              )}
            >
              <Art src={goodArt[g]} size={24} />
              {goodName[g]}
            </button>
          ))}
        </div>
      )}

      {tab === "storage" ? (
        <StorageTab />
      ) : error && !book ? (
        <ErrorState message={error} onRetry={load} />
      ) : !book || book.good !== good ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-20 animate-pulse rounded-xl bg-surface" />
          ))}
        </div>
      ) : tab === "buy" ? (
        <BuyTab book={book} fish={have("fish")} onDone={after} />
      ) : tab === "sell" ? (
        <SellTab key={good} book={book} stock={have(good)} openCount={mineOpen.length} onDone={after} />
      ) : (
        <MineTab offers={mineOpen} onDone={after} />
      )}

      <Link
        href="/play/night-market"
        className="flex min-h-14 items-center gap-3 rounded-xl border border-voucher/40 bg-voucher/10 px-3 hover:border-voucher"
      >
        <Moon className="size-5 text-voucher" aria-hidden />
        <span className="flex-1 text-sm font-semibold">{t.nightMarket}</span>
        <ChevronLeft className="size-4 text-text-muted" aria-hidden />
      </Link>
    </div>
  );
}

function BuyTab({ book, fish, onDone }: { book: TradeBook; fish: number; onDone: () => Promise<void> }) {
  const offers = book.offers.filter((o) => !o.mine && o.status === "OPEN" && o.quantityLeft > 0);
  const [open, setOpen] = React.useState<TradeOffer | null>(null);
  const [qty, setQty] = React.useState(1);
  const [pending, setPending] = React.useState(false);
  const g = goodName[book.good];

  function start(o: TradeOffer) {
    setOpen(o);
    setQty(Math.max(1, Math.min(o.quantityLeft, Math.floor(fish / o.priceFish))));
  }

  async function confirm() {
    if (!open || pending) return;
    setPending(true);
    try {
      await buyOffer(open.id, qty);
      toast.success(t.bought(num(qty), g));
      setOpen(null);
      await onDone();
    } catch (e) {
      if (e instanceof ApiError && (e.code === "OFFER_GONE" || e.status === 409)) {
        toast.error(t.quoteChanged);
        setOpen(null);
        await onDone();
      } else {
        toast.error(e instanceof ApiError ? e.message : t.failed);
      }
    } finally {
      setPending(false);
    }
  }

  if (offers.length === 0) {
    return (
      <p className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted">
        <Package className="size-6" aria-hidden />
        {t.noOffers(g)}
      </p>
    );
  }
  const total = open ? qty * open.priceFish : 0;
  return (
    <>
      <ul className="flex flex-col gap-2">
        {offers.map((o) => {
          const poor = fish < o.priceFish;
          return (
            <li key={o.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
              <Art src={goodArt[o.good]} size={36} className="rounded-lg bg-background/60 p-1" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1 text-sm font-semibold">
                  <Art src="resources/fish" size={16} />
                  <bdi className="tabular-nums">{num(o.priceFish)}</bdi>
                  <span className="text-xs font-normal text-text-muted">{t.perUnit}</span>
                </p>
                <p className="truncate text-xs text-text-muted">
                  <bdi>{o.seller}</bdi> · {t.left(num(o.quantityLeft))} · {ago(o.createdAt)}
                </p>
              </div>
              <Button variant="gold" className="min-h-11 shrink-0" disabled={poor} onClick={() => start(o)}>
                {poor ? t.notEnoughFish : t.buy}
              </Button>
            </li>
          );
        })}
      </ul>
      <Sheet open={open !== null} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent className="theme-noir">
          {open && (
            <>
              <SheetHeader>
                <SheetTitle>{t.buyTitle(g)}</SheetTitle>
                <SheetDescription>
                  <bdi>{open.seller}</bdi> · {num(open.priceFish)} ماهی {t.perUnit}
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-col gap-4 p-5 pt-0">
                <label htmlFor="buy-qty" className="text-xs text-text-muted">
                  {t.howMany}
                </label>
                <Stepper id="buy-qty" label={t.howMany} value={qty} min={1} max={open.quantityLeft} onChange={setQty} />
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <div className="rounded-lg bg-background/50 p-2">
                    <dt className="text-xs text-text-muted">{t.total}</dt>
                    <dd className={cn("font-bold tabular-nums", total > fish && "text-danger")}>{num(total)} ماهی</dd>
                  </div>
                  <div className="rounded-lg bg-background/50 p-2">
                    <dt className="text-xs text-text-muted">{t.yourFish}</dt>
                    <dd className="font-bold tabular-nums">{num(fish)}</dd>
                  </div>
                </dl>
                {total > fish && <p className="text-xs text-danger">{t.notEnoughFish}</p>}
                <Button variant="gold" size="lg" disabled={pending || total > fish || qty < 1} onClick={confirm}>
                  {pending ? "…" : t.confirmBuy(num(qty))}
                </Button>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function SellTab({
  book,
  stock,
  openCount,
  onDone,
}: {
  book: TradeBook;
  stock: number;
  openCount: number;
  onDone: () => Promise<void>;
}) {
  const maxQty = Math.min(stock, MAX_QTY);
  const [qty, setQty] = React.useState(Math.min(100, maxQty));
  // The stock can arrive after the form: start from a sensible amount then.
  const [seeded, setSeeded] = React.useState(stock > 0);
  if (!seeded && stock > 0) {
    setSeeded(true);
    setQty(Math.min(100, maxQty));
  }
  const [price, setPrice] = React.useState(3);
  const [pending, setPending] = React.useState(false);
  const g = goodName[book.good];
  const full = openCount >= MAX_OFFERS;
  const badQty = qty < 1 || qty > maxQty;
  const badPrice = price < 1 || price > MAX_PRICE;
  const total = qty * price;
  const net = total - Math.floor((total * book.feePct) / 100);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || full || badQty || badPrice) return;
    setPending(true);
    try {
      await createOffer(book.good, qty, price);
      toast.success(t.listed(num(qty), g));
      await onDone();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4" noValidate>
      <p className="flex items-center justify-between text-sm">
        <span className="font-semibold">{t.sellTitle(g)}</span>
        <span className="text-xs text-text-muted">{t.youHave(num(stock))}</span>
      </p>
      {full && <p className="rounded-lg bg-danger/10 p-2 text-xs text-danger">{t.maxOffers(MAX_OFFERS)}</p>}
      <div className="flex flex-col gap-1">
        <label htmlFor="sell-qty" className="text-xs text-text-muted">
          {t.qty}
        </label>
        <Stepper id="sell-qty" label={t.qty} value={qty} min={0} max={maxQty} onChange={setQty} />
        {badQty && <p className="text-xs text-danger">{t.badQty}</p>}
      </div>
      <div className="flex flex-col gap-1">
        <label htmlFor="sell-price" className="text-xs text-text-muted">
          {t.price}
        </label>
        <Stepper id="sell-price" label={t.price} value={price} min={0} max={MAX_PRICE} onChange={setPrice} />
        {badPrice && <p className="text-xs text-danger">{t.badPrice(MAX_PRICE)}</p>}
      </div>
      <div className="flex items-center justify-between rounded-lg bg-background/50 p-3 text-sm">
        <span className="text-xs text-text-muted">{t.youGet}</span>
        <span className="flex items-center gap-1 font-bold">
          <Art src="resources/fish" size={16} />
          <bdi className="tabular-nums">{badQty || badPrice ? "—" : num(net)}</bdi>
        </span>
      </div>
      <p className="text-[11px] text-text-muted">
        {t.fee(book.feePct)}. {t.goodsLeave}
      </p>
      <Button type="submit" variant="gold" size="lg" disabled={pending || full || badQty || badPrice}>
        {pending ? "…" : t.listIt}
      </Button>
    </form>
  );
}

function MineTab({ offers, onDone }: { offers: TradeOffer[]; onDone: () => Promise<void> }) {
  const [cancel, setCancel] = React.useState<TradeOffer | null>(null);
  const [pending, setPending] = React.useState(false);

  async function confirm() {
    if (!cancel || pending) return;
    setPending(true);
    try {
      await cancelOffer(cancel.id);
      toast.success(t.cancelled);
      setCancel(null);
      await onDone();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <p className="text-xs text-text-muted">{t.openCount(offers.length, MAX_OFFERS)}</p>
      {offers.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-text-muted">{t.noMine}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {offers.map((o) => (
            <li key={o.id} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
              <Art src={goodArt[o.good]} size={36} className="rounded-lg bg-background/60 p-1" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">
                  {goodName[o.good]} · <bdi className="tabular-nums">{num(o.priceFish)}</bdi> ماهی {t.perUnit}
                </p>
                <p className="text-xs text-text-muted">
                  {t.sold(num(o.quantityTotal - o.quantityLeft), num(o.quantityTotal))} · {ago(o.createdAt)}
                </p>
              </div>
              <Button variant="secondary" className="min-h-11 shrink-0" onClick={() => setCancel(o)}>
                <Trash2 aria-hidden /> {t.cancel}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={cancel !== null} onOpenChange={(v) => !v && setCancel(null)}>
        <DialogContent className="theme-noir">
          <DialogHeader>
            <DialogTitle>{t.cancelTitle}</DialogTitle>
            <DialogDescription>{t.cancelBody}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" className="min-h-11">
                {t.keep}
              </Button>
            </DialogClose>
            <Button variant="danger" className="min-h-11" disabled={pending} onClick={confirm}>
              {pending ? "…" : t.cancelYes}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Handoff page 10: what is in the store, how full it is and what comes in per hour. */
function StorageTab() {
  const { hideout } = useShell();
  if (!hideout) {
    return <div className="h-64 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;
  }
  const cap = hideout.capacity;
  return (
    <section className="flex flex-col gap-2">
      <p className="flex items-center gap-2 text-sm">
        <Warehouse className="size-4 text-ice" aria-hidden /> {t.storageCap(num(cap))}
      </p>
      <ul className="flex flex-col gap-2">
        {hideout.goods.map((g) => {
          const pct = Math.min(100, (g.amount / cap) * 100);
          const state = g.amount === 0 ? "empty" : pct >= 100 ? "full" : pct >= 85 ? "near" : "ok";
          return (
            <li key={g.key} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
              <div className="flex items-center gap-3">
                <Art src={goodArt[g.key]} size={32} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{goodName[g.key]}</p>
                  <p className="text-xs text-text-muted">
                    {g.perHour > 0 ? t.perHour(num(g.perHour)) : t.noProduction}
                  </p>
                </div>
                <p className="text-end">
                  <bdi className="text-sm font-bold tabular-nums">{short(g.amount)}</bdi>
                  <span className="text-xs text-text-muted"> / {short(cap)}</span>
                </p>
              </div>
              <div
                className="h-2 overflow-hidden rounded-full bg-background"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={cap}
                aria-valuenow={g.amount}
              >
                <div
                  className={cn("h-full rounded-full", state === "full" ? "bg-danger" : state === "near" ? "bg-gold" : "bg-ice")}
                  style={{ inlineSize: `${pct}%` }}
                />
              </div>
              {state !== "ok" && (
                <p className={cn("text-xs", state === "full" ? "text-danger" : state === "near" ? "text-gold" : "text-text-muted")}>
                  {state === "full" ? t.full : state === "near" ? t.nearFull : t.empty}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-text-muted">{t.storageNote}</p>
      <Button asChild variant="secondary" className="min-h-11">
        <Link href="/play">{t.growStorage}</Link>
      </Button>
    </section>
  );
}

/** Handoff pages 08-10: goods market (buy, sell, my offers) and storage. Fish only, never coins. */
export default function MarketPage() {
  return (
    <Suspense fallback={<div className="m-4 h-64 animate-pulse rounded-2xl bg-surface" />}>
      <MarketInner />
    </Suspense>
  );
}
