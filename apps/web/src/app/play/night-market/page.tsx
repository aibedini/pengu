"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Clock, Shirt } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getCatalog, getPenguin, purchase } from "@/lib/api";
import type { EquipmentSlot, MarketCatalog, MarketItem, Rarity } from "@/lib/types";
import { duration, itemName, nightMarketText as t, num, rarityName, slotName } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useNow } from "@/components/play/safehouse-lib";
import { useShell } from "@/components/play/shell-data";

const SLOTS: EquipmentSlot[] = ["HEAD", "BODY", "GADGET", "TACTIC"];
const RARITIES: Rarity[] = ["COMMON", "RARE", "EPIC", "LEGENDARY"];
const FRAME: Record<Rarity, string> = {
  COMMON: "border-common/50",
  RARE: "border-rare/60",
  EPIC: "border-epic/60",
  LEGENDARY: "border-legendary/70 shadow-[0_0_16px_-6px_var(--color-legendary)]",
};
const TEXT: Record<Rarity, string> = { COMMON: "text-common", RARE: "text-rare", EPIC: "text-epic", LEGENDARY: "text-legendary" };

function ItemArt({ item, size }: { item: MarketItem; size: number }) {
  if (item.assetUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.assetUrl} alt="" width={size} height={size} className="shrink-0 object-contain" />;
  }
  return <Art src={`equipment/${item.slot.toLowerCase()}_${item.rarity.toLowerCase()}`} size={size} />;
}

function Price({ item, test }: { item: MarketItem; test: boolean }) {
  const coin = item.currency === "CASH_COINS";
  return (
    <span className="inline-flex items-center gap-1 text-sm font-bold tabular-nums">
      <Art src={coin ? "resources/coin" : "resources/voucher"} size={18} />
      <bdi>{num(item.price)}</bdi>
      {coin && test && <span className="rounded bg-gold px-1 text-[10px] font-semibold text-on-gold">{t.testTag}</span>}
    </span>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "min-h-11 shrink-0 rounded-full border px-4 text-sm transition-colors",
        on ? "border-ice bg-ice/15 text-ice" : "border-border bg-surface hover:border-border-strong"
      )}
    >
      {children}
    </button>
  );
}

/** Handoff 17: today's cosmetic gear. Prices and currencies come from the server; the ledger moves the money. */
export default function PlayNightMarket() {
  const shell = useShell();
  const now = useNow();
  const [catalog, setCatalog] = React.useState<MarketCatalog | null>(null);
  const [owned, setOwned] = React.useState<Set<string>>(new Set());
  const [failed, setFailed] = React.useState(false);
  const [slot, setSlot] = React.useState<EquipmentSlot | null>(null);
  const [rarity, setRarity] = React.useState<Rarity | null>(null);
  const [picked, setPicked] = React.useState<MarketItem | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(() => {
    setFailed(false);
    getCatalog().then(setCatalog, () => setFailed(true));
    getPenguin().then(
      (p) => setOwned(new Set(p.inventory.map((i) => i.itemId))),
      () => undefined
    );
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  const left = catalog ? Math.round((new Date(catalog.refreshesAt).getTime() - now) / 1000) : null;
  const refreshed = left !== null && left <= 0;
  React.useEffect(() => {
    if (!refreshed) return;
    const id = setTimeout(load, 3000);
    return () => clearTimeout(id);
  }, [refreshed, load]);

  async function buy(item: MarketItem) {
    setBusy(true);
    try {
      const res = await purchase(item.itemId, item.currency);
      setOwned((s) => new Set(s).add(item.itemId));
      setPicked(null);
      shell.refresh();
      toast.success(t.bought(itemName(res.item.name)), { description: t.boughtSub });
    } catch (err) {
      if (err instanceof ApiError && err.code === "ITEM_NOT_IN_CATALOG") load();
      toast.error(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  }

  if (failed) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={load} />
      </div>
    );
  }
  if (!catalog) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </div>
    );
  }

  const testMoney = shell.home?.fakeMoneyMode !== false;
  const items = catalog.items.filter((i) => (!slot || i.slot === slot) && (!rarity || i.rarity === rarity));
  const balanceOf = (item: MarketItem) =>
    shell.home ? (item.currency === "CASH_COINS" ? shell.home.balances.cashCoins : shell.home.balances.voucherCoins) : null;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/market" back={t.back} title={t.title} sub={t.sub} />

      <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-3">
        <p className="flex items-center gap-2 text-sm font-semibold" role="status">
          <Clock className="size-4 shrink-0 text-ice" aria-hidden />
          {refreshed ? t.refreshNow : t.refresh(duration(left ?? 0))}
        </p>
        <p className="flex items-center gap-2 text-xs text-text-muted">
          <Shirt className="size-4 shrink-0" aria-hidden /> {t.cosmetic}
        </p>
      </div>
      {testMoney && <p className="text-xs text-gold">{t.test}</p>}

      <div className="flex flex-col gap-2">
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={t.filterSlot}>
          <Chip on={slot === null} onClick={() => setSlot(null)}>
            {t.all}
          </Chip>
          {SLOTS.map((s) => (
            <Chip key={s} on={slot === s} onClick={() => setSlot(s)}>
              {slotName[s]}
            </Chip>
          ))}
        </div>
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label={t.filterRarity}>
          <Chip on={rarity === null} onClick={() => setRarity(null)}>
            {t.allRarity}
          </Chip>
          {RARITIES.map((r) => (
            <Chip key={r} on={rarity === r} onClick={() => setRarity(r)}>
              <span className={TEXT[r]}>{rarityName[r]}</span>
            </Chip>
          ))}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-6 text-center text-sm text-text-muted">
          <p>{catalog.items.length === 0 ? t.emptyAll : t.empty}</p>
          {catalog.items.length > 0 && (
            <Button variant="secondary" className="h-11" onClick={() => { setSlot(null); setRarity(null); }}>
              {t.clear}
            </Button>
          )}
        </div>
      ) : (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
          {items.map((item) => {
            const have = owned.has(item.itemId);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => setPicked(item)}
                  className={cn(
                    "flex h-full w-full flex-col items-center gap-2 rounded-xl border-2 bg-surface p-3 text-center transition-colors hover:bg-surface-elevated",
                    FRAME[item.rarity],
                    have && "opacity-70"
                  )}
                >
                  <div className="relative">
                    <ItemArt item={item} size={72} />
                    {have && (
                      <span className="absolute -top-1 -end-2 flex items-center gap-0.5 rounded-full bg-success px-1.5 text-[10px] font-semibold text-background">
                        <Check className="size-3" aria-hidden /> {t.owned}
                      </span>
                    )}
                  </div>
                  <span className="line-clamp-2 text-sm font-semibold">{itemName(item.name)}</span>
                  <span className="text-[11px] text-text-muted">
                    {slotName[item.slot]} • <span className={TEXT[item.rarity]}>{rarityName[item.rarity]}</span>
                  </span>
                  <Price item={item} test={testMoney} />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <Sheet open={picked !== null} onOpenChange={(o) => !o && !busy && setPicked(null)}>
        <SheetContent className="theme-noir">
          {picked && (() => {
            const have = owned.has(picked.itemId);
            const bal = balanceOf(picked);
            const short = bal !== null && bal < picked.price;
            return (
              <>
                <SheetHeader>
                  <SheetTitle>{itemName(picked.name)}</SheetTitle>
                  <SheetDescription>
                    {slotName[picked.slot]} • <span className={TEXT[picked.rarity]}>{rarityName[picked.rarity]}</span> • {t.cosmetic}
                  </SheetDescription>
                </SheetHeader>
                <div className="flex flex-col gap-4 p-5 pt-0">
                  <div className={cn("grid place-items-center rounded-xl border-2 bg-surface py-6", FRAME[picked.rarity])}>
                    <ItemArt item={picked} size={120} />
                  </div>
                  <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-sm">
                    <dt className="text-text-muted">{t.price}</dt>
                    <dd><Price item={picked} test={testMoney} /></dd>
                    {bal !== null && !have && (
                      <>
                        <dt className="text-text-muted">{t.balance}</dt>
                        <dd className="tabular-nums"><bdi>{num(bal)}</bdi></dd>
                        <dt className="text-text-muted">{t.after}</dt>
                        <dd className={cn("tabular-nums", short && "text-combat")}><bdi>{num(bal - picked.price)}</bdi></dd>
                      </>
                    )}
                  </dl>
                  {have ? (
                    <>
                      <p className="text-sm text-text-muted">{t.ownedNote}</p>
                      <Button asChild variant="secondary" className="h-11">
                        <Link href="/play/penguin">{t.toPenguin}</Link>
                      </Button>
                    </>
                  ) : short ? (
                    <>
                      <p className="text-sm text-combat" role="alert">{t.short}</p>
                      <Button asChild variant="secondary" className="h-11">
                        <Link href="/play/wallet">{t.wallet}</Link>
                      </Button>
                    </>
                  ) : (
                    <Button variant="gold" size="lg" className="h-12" disabled={busy} onClick={() => buy(picked)}>
                      {busy ? t.buying : t.buy}
                    </Button>
                  )}
                </div>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>
    </div>
  );
}
