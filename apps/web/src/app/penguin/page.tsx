"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Brain,
  HardHat,
  Lock,
  Shirt,
  Swords,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";

import { ApiError, getPenguin, putLoadout } from "@/lib/api";
import type {
  EquipmentSlot,
  InventoryItem,
  LoadoutBody,
  PenguinResponse,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { EmptyState } from "@/components/game/empty-state";
import { EquipmentCard } from "@/components/game/equipment-card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { PenguinRenderer } from "@/components/game/penguin-renderer";
import { RarityBadge } from "@/components/game/rarity-badge";
import { StatBar } from "@/components/game/stat-bar";
import { Skeleton } from "@/components/ui/skeleton";
import { itemName, num, slotName, statName } from "@/lib/fa";

const SLOTS = [
  { slot: "HEAD", label: slotName.HEAD, icon: HardHat, key: "headItemId" },
  { slot: "BODY", label: slotName.BODY, icon: Shirt, key: "bodyItemId" },
  { slot: "GADGET", label: slotName.GADGET, icon: Wrench, key: "gadgetItemId" },
  { slot: "TACTIC", label: slotName.TACTIC, icon: Brain, key: "tacticItemId" },
] as const;

type SlotKey = (typeof SLOTS)[number]["key"];

type StatKey = "power" | "guard" | "speed" | "tactics";

function statDeltas(
  item: InventoryItem,
  equipped: InventoryItem | undefined
): Partial<Record<StatKey, number>> {
  const deltas: Partial<Record<StatKey, number>> = {};
  for (const key of ["power", "guard", "speed", "tactics"] as const) {
    const delta = (item.stats[key] ?? 0) - (equipped?.stats[key] ?? 0);
    if (delta !== 0) deltas[key] = delta;
  }
  return deltas;
}

export default function PenguinPage() {
  const router = useRouter();
  const [data, setData] = React.useState<PenguinResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [openSlot, setOpenSlot] = React.useState<EquipmentSlot | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [bannerDismissed, setBannerDismissed] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await getPenguin());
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

  async function changeLoadout(slotKey: SlotKey, itemId: string | null) {
    setBusy(true);
    try {
      const next = await putLoadout({ [slotKey]: itemId } as LoadoutBody);
      setData(next);
      setOpenSlot(null);
      toast.success(itemId ? "پوشیدش" : "درش آورد");
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        toast.error("وسایل برای دعوای امشب قفل شده");
        setOpenSlot(null);
        setBannerDismissed(false);
        refetch(); // sync server state (loadoutLocked may have flipped)
      } else {
        toast.error(err instanceof ApiError ? err.message : "عوض نشد. دوباره امتحان کن.");
      }
    } finally {
      setBusy(false);
    }
  }

  if (loading && !data) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="aspect-square w-full rounded-2xl" />
        <LoadingState rows={3} />
      </main>
    );
  }

  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={refetch} />
      </main>
    );
  }

  if (!data) {
    // 401 — redirect to /dev-login is in flight
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={3} />
      </main>
    );
  }

  const { stats, layers, loadoutLocked, inventory } = data;
  const equippedBySlot = (slot: EquipmentSlot) =>
    inventory.find((i) => i.slot === slot && i.equipped);
  const xpForNext = stats.level * 100;
  const openSlotConfig = SLOTS.find((s) => s.slot === openSlot);
  const openSlotItems = openSlot
    ? inventory.filter((i) => i.slot === openSlot)
    : [];

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      {/* Header */}
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">پنگوئن</h1>
        <div className="flex items-center gap-2">
          <Badge variant="outline">سطح {num(stats.level)}</Badge>
          <Badge variant="ice">
            <Swords />
            قدرت {num(stats.combatRating)}
          </Badge>
        </div>
      </header>

      {/* Lock banner */}
      {loadoutLocked && !bannerDismissed && (
        <div className="flex items-center gap-2 rounded-xl border border-cash-coin/30 bg-cash-coin/10 px-3 py-2.5 text-sm text-cash-coin">
          <Lock className="size-4 shrink-0" />
          <span className="flex-1">وسایل برای دعوای امشب قفل شده</span>
          <button
            aria-label="بستن"
            onClick={() => setBannerDismissed(true)}
            className="rounded-md p-1 transition-colors duration-200 ease-out-expo hover:bg-cash-coin/10"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      {/* Hero */}
      <PenguinRenderer layers={layers} className="animate-fade-up" />

      {/* Stats */}
      <section className="flex flex-col gap-3">
        <Card className="flex items-center gap-4 p-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
            <Swords className="size-5" strokeWidth={1.5} />
          </span>
          <div className="flex-1">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
              قدرت دعوا
            </p>
            <p className="font-display text-2xl font-bold tabular-nums tracking-tight">
              {num(stats.combatRating)}
            </p>
          </div>
          <div className="text-end">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
              امتیاز تا سطح {num(stats.level + 1)}
            </p>
            <p className="font-display text-sm font-semibold tabular-nums text-cash-coin">
              {num(Math.min(stats.xp, xpForNext))} از {num(xpForNext)}
            </p>
            <Progress
              value={(Math.min(stats.xp, xpForNext) / xpForNext) * 100}
              indicatorClassName="bg-cash-coin"
              className="mt-1.5 w-24"
            />
          </div>
        </Card>

        <Card className="flex flex-col gap-3 p-4">
          <StatBar label={statName.power} value={stats.power} tone="combat" />
          <StatBar label={statName.guard} value={stats.guard} tone="ice" />
          <StatBar label={statName.speed} value={stats.speed} tone="success" />
          <StatBar label={statName.tactics} value={stats.tactics} tone="epic" />
        </Card>
      </section>

      {/* Equipment slots */}
      <section className="flex flex-col gap-3">
        <h2 className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
          وسایل
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {SLOTS.map(({ slot, label, icon: Icon }) => {
            const equipped = equippedBySlot(slot);
            return (
              <button
                key={slot}
                disabled={loadoutLocked}
                onClick={() => setOpenSlot(slot)}
                className={cn(
                  "flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3 text-start transition-all duration-200 ease-out-expo",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ice/50",
                  loadoutLocked
                    ? "cursor-not-allowed opacity-50"
                    : "hover:border-border-strong active:scale-[0.98]"
                )}
              >
                <span className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.16em] text-text-muted">
                  <Icon className="size-3.5" strokeWidth={1.5} />
                  {label}
                </span>
                {equipped ? (
                  <span className="flex flex-col gap-1.5">
                    <span className="truncate font-display text-sm font-semibold tracking-tight">
                      {itemName(equipped.name)}
                    </span>
                    <RarityBadge rarity={equipped.rarity} />
                  </span>
                ) : (
                  <span className="font-display text-sm font-semibold text-text-muted">
                    خالی
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Slot picker sheet */}
      <Sheet open={openSlot !== null} onOpenChange={(open) => !open && setOpenSlot(null)}>
        <SheetContent>
          {openSlotConfig && (
            <>
              <SheetHeader>
                <SheetTitle>{openSlotConfig.label}</SheetTitle>
                <SheetDescription>
                  عددها نشون می‌ده نسبت به وسیله‌ی الانت چی عوض می‌شه.
                </SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-5 pt-0">
                {equippedBySlot(openSlotConfig.slot) && (
                  <button
                    disabled={busy}
                    onClick={() => changeLoadout(openSlotConfig.key, null)}
                    className="rounded-2xl border border-dashed border-border-strong bg-surface p-4 text-center text-sm font-medium text-text-muted transition-all duration-200 ease-out-expo hover:border-combat/40 hover:text-combat active:scale-[0.98] disabled:opacity-40"
                  >
                    Unequip {equippedBySlot(openSlotConfig.slot)?.name}
                  </button>
                )}
                {openSlotItems.length === 0 ? (
                  <EmptyState
                    title={`هنوز ${openSlotConfig.label} نداری`}
                    description="نصفه‌شب فروشگاه جنس تازه میاره."
                  />
                ) : (
                  openSlotItems.map((item) => {
                    const equipped = equippedBySlot(openSlotConfig.slot);
                    const isCurrent = equipped?.id === item.id;
                    return (
                      <button
                        key={item.id}
                        disabled={busy || isCurrent}
                        onClick={() => changeLoadout(openSlotConfig.key, item.id)}
                        className="text-start transition-all duration-200 ease-out-expo active:scale-[0.98] disabled:opacity-60"
                      >
                        <EquipmentCard
                          item={item}
                          comparison={isCurrent ? null : statDeltas(item, equipped)}
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
