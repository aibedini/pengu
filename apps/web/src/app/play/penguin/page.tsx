"use client";

import * as React from "react";
import Link from "next/link";
import { Brain, Check, Dumbbell, Lock, Shield, Wind, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getFightBuild, getPenguin, putLoadout } from "@/lib/api";
import type { EquipmentSlot, FightBuildState, InventoryItem, LoadoutBody, PenguinResponse, Rarity } from "@/lib/types";
import { itemName, num, penguinText as t, rarityName, slotName, statName } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const SLOTS: { slot: EquipmentSlot; key: keyof LoadoutBody }[] = [
  { slot: "HEAD", key: "headItemId" },
  { slot: "BODY", key: "bodyItemId" },
  { slot: "GADGET", key: "gadgetItemId" },
  { slot: "TACTIC", key: "tacticItemId" },
];
const FRAME: Record<Rarity, string> = {
  COMMON: "border-common/60",
  RARE: "border-rare/70",
  EPIC: "border-epic/70",
  LEGENDARY: "border-legendary/80 shadow-[0_0_16px_-4px_var(--color-legendary)]",
};
const TEXT: Record<Rarity, string> = { COMMON: "text-common", RARE: "text-rare", EPIC: "text-epic", LEGENDARY: "text-legendary" };
const STATS: { key: "power" | "guard" | "speed" | "tactics"; icon: LucideIcon }[] = [
  { key: "power", icon: Dumbbell },
  { key: "guard", icon: Shield },
  { key: "speed", icon: Wind },
  { key: "tactics", icon: Brain },
];

function ItemArt({ item, slot, size }: { item: InventoryItem | null; slot: EquipmentSlot; size: number }) {
  if (item?.assetUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={item.assetUrl} alt="" width={size} height={size} className="shrink-0 object-contain" />;
  }
  return (
    <Art
      src={`equipment/${slot.toLowerCase()}_${(item?.rarity ?? "COMMON").toLowerCase()}`}
      size={size}
      className={item ? undefined : "opacity-25 grayscale"}
    />
  );
}

/** Handoff 16: the penguin, four cosmetic slots, and the (equal) fight stats from the plan. */
export default function PlayPenguin() {
  const shell = useShell();
  const [data, setData] = React.useState<PenguinResponse | null>(null);
  const [build, setBuild] = React.useState<FightBuildState | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [open, setOpen] = React.useState<EquipmentSlot | null>(null);
  const [pending, setPending] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    setFailed(false);
    getPenguin().then(setData, () => setFailed(true));
    getFightBuild().then(setBuild, () => setBuild(null));
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  async function change(key: keyof LoadoutBody, itemId: string | null) {
    setPending(itemId ?? "off");
    try {
      setData(await putLoadout({ [key]: itemId } as LoadoutBody));
      setOpen(null);
      toast.success(itemId ? t.wore : t.tookOff);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error(t.lockedToast);
        setOpen(null);
        load();
      } else {
        toast.error(err instanceof ApiError ? err.message : t.failed);
      }
    } finally {
      setPending(null);
    }
  }

  if (failed) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={load} />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </div>
    );
  }

  const worn = (slot: EquipmentSlot) => data.inventory.find((i) => i.slot === slot && i.equipped) ?? null;
  const rank = shell.progress?.rank.key ?? "associate";
  const openCfg = SLOTS.find((s) => s.slot === open);
  const openItems = open ? data.inventory.filter((i) => i.slot === open) : [];
  const level = shell.progress?.level ?? data.stats.level;

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <BackHeader href="/play/battle" back={t.back} title={t.title} sub={t.sub} />

      {data.loadoutLocked && (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-gold/40 bg-gold/10 p-3 text-sm">
          <Lock className="size-5 shrink-0 text-gold" aria-hidden />
          <span>{t.locked}</span>
        </div>
      )}

      <section className="grid gap-3 overflow-hidden rounded-xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background p-3 sm:grid-cols-[minmax(0,14rem)_1fr]">
        <div className="relative grid place-items-center">
          <Art src={`characters/${rank}`} size={200} className="drop-shadow-xl" alt={shell.progress?.rank.title ?? ""} />
          <span className="absolute bottom-1 rounded-full border border-border bg-background/80 px-3 py-0.5 text-xs font-semibold">
            {t.level(level)}
          </span>
        </div>
        <div className="grid grid-cols-4 gap-2 self-center sm:grid-cols-2">
          {SLOTS.map(({ slot }) => {
            const item = worn(slot);
            const owned = data.inventory.filter((i) => i.slot === slot).length;
            return (
              <button
                key={slot}
                type="button"
                disabled={data.loadoutLocked}
                onClick={() => setOpen(slot)}
                aria-label={t.slotAria(slotName[slot], item ? itemName(item.name) : t.empty)}
                className={cn(
                  "flex min-h-11 flex-col items-center gap-1 rounded-xl border-2 bg-surface p-2 text-center transition-colors hover:bg-surface-elevated disabled:opacity-50",
                  item ? FRAME[item.rarity] : "border-dashed border-border"
                )}
              >
                <ItemArt item={item} slot={slot} size={52} />
                <span className="text-xs font-semibold">{slotName[slot]}</span>
                <span className={cn("line-clamp-1 text-[10px]", item ? TEXT[item.rarity] : "text-text-muted")}>
                  {item ? itemName(item.name) : owned > 0 ? t.owned(owned) : t.empty}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="stats-h" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="stats-h" className="text-sm font-bold">
            {t.stats}
          </h2>
          <Button asChild variant="outline" size="md" className="h-11">
            <Link href="/play/battle/plan">{t.editPlan}</Link>
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STATS.map(({ key, icon: Icon }) => (
            <div key={key} className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface p-3">
              <span className="flex items-center gap-1.5 text-xs text-text-muted">
                <Icon className="size-4 text-ice" aria-hidden />
                {statName[key]}
              </span>
              <span className="text-2xl font-bold tabular-nums">{build ? num(build.build[key]) : "—"}</span>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-text-muted">{t.statsNote}</p>
      </section>

      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent className="theme-noir">
          {openCfg && (
            <>
              <SheetHeader>
                <SheetTitle>{t.pickTitle(slotName[openCfg.slot])}</SheetTitle>
                <SheetDescription>{t.pickSub}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-5 pt-0">
                {openItems.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border p-6 text-center">
                    <ItemArt item={null} slot={openCfg.slot} size={56} />
                    <p className="text-sm text-text-muted">{t.none(slotName[openCfg.slot])}</p>
                    <Button asChild variant="gold" className="h-11">
                      <Link href="/play/night-market">{t.shop}</Link>
                    </Button>
                  </div>
                ) : (
                  openItems.map((item) => (
                    <div
                      key={item.id}
                      className={cn("flex items-center gap-3 rounded-xl border-2 bg-surface p-3", item.equipped ? FRAME[item.rarity] : "border-border")}
                    >
                      <ItemArt item={item} slot={openCfg.slot} size={48} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{itemName(item.name)}</p>
                        <p className={cn("text-[11px]", TEXT[item.rarity])}>
                          {rarityName[item.rarity]}
                          {item.equipped && (
                            <span className="ms-2 inline-flex items-center gap-1 text-success">
                              <Check className="size-3" aria-hidden /> {t.wearing}
                            </span>
                          )}
                        </p>
                      </div>
                      {item.equipped ? (
                        <Button variant="ghost" className="h-11" disabled={pending !== null} onClick={() => change(openCfg.key, null)}>
                          {pending === "off" ? "…" : t.takeOff}
                        </Button>
                      ) : (
                        <Button variant="gold" className="h-11" disabled={pending !== null} onClick={() => change(openCfg.key, item.id)}>
                          {pending === item.id ? "…" : t.wear}
                        </Button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
