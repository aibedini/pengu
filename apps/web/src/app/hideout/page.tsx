"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, Hammer, Lock, Map as MapIcon, Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getHideout, getHideoutCatalog, upgradeBuilding } from "@/lib/api";
import type { BuildingKey, GoodKey, Hideout, HideoutCatalog } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { buildingLabel, compact, formatDuration, goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";

const SLOTS = 8;

/** Seconds elapsed on the client clock since the server snapshot. */
function useNow(intervalMs = 1000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** Wall-clock stamp for a server snapshot (called from event handlers only). */
function clientNow() {
  return Date.now();
}

function resolveCost(cost: Record<string, number>, racket: GoodKey): [GoodKey, number][] {
  return Object.entries(cost).map(([k, v]) => [(k === "racket" ? racket : k) as GoodKey, v]);
}

export default function HideoutPage() {
  const router = useRouter();
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [catalog, setCatalog] = React.useState<HideoutCatalog | null>(null);
  const [fetchedAt, setFetchedAt] = React.useState(0);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busySlot, setBusySlot] = React.useState<number | null>(null);
  const now = useNow();

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [h, c] = await Promise.all([getHideout(), getHideoutCatalog()]);
      setHideout(h);
      setCatalog(c);
      setFetchedAt(clientNow());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the hideout."));
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  // Refetch when the running construction finishes.
  const finishesAt = hideout?.queue ? Date.parse(hideout.queue.finishesAt) : null;
  React.useEffect(() => {
    if (!finishesAt) return;
    const ms = finishesAt - Date.now() + 1500;
    const id = setTimeout(() => refetch(), Math.max(1000, ms));
    return () => clearTimeout(id);
  }, [finishesAt, refetch]);

  async function build(slot: number, building?: BuildingKey) {
    setBusySlot(slot);
    try {
      const h = await upgradeBuilding(slot, building);
      setHideout(h);
      setFetchedAt(clientNow());
      toast.success("Construction started");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not start construction");
    } finally {
      setBusySlot(null);
    }
  }

  if (loading && !hideout) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  if (error || !hideout || !catalog) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const racket = hideout.district.racket;
  const elapsedH = Math.max(0, (now - fetchedAt) / 3_600_000);
  const stock = (key: GoodKey) => {
    const g = hideout.goods.find((x) => x.key === key);
    if (!g) return 0;
    if (g.amount >= hideout.capacity) return g.amount;
    return Math.min(hideout.capacity, g.amount + g.perHour * elapsedH);
  };
  const levels = new Map(hideout.buildings.map((b) => [b.building, b.level]));
  const hqLevel = levels.get("headquarters") ?? 1;
  const bySlot = new Map(hideout.buildings.map((b) => [b.slot, b]));
  const unbuilt = catalog.buildings.filter((b) => !levels.has(b.key));
  const queue = hideout.queue;
  const firstEmpty = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !bySlot.has(i));

  function nextLevelInfo(key: BuildingKey, level: number) {
    const spec = catalog?.buildings.find((b) => b.key === key);
    const next = spec?.levels.find((l) => l.level === level + 1);
    if (!next) return null;
    const cost = resolveCost(next.cost, racket);
    const affordable = cost.every(([k, v]) => stock(k) >= v);
    return { cost, seconds: next.buildSeconds, affordable };
  }

  function CostLine({ cost }: { cost: [GoodKey, number][] }) {
    return (
      <span className="flex flex-wrap gap-x-2 text-xs tabular-nums text-text-muted">
        {cost.map(([k, v]) => {
          const Icon = goodMeta[k].icon;
          return (
            <span key={k} className={cn("inline-flex items-center gap-1", stock(k) < v && "text-danger")}>
              <Icon className="size-3" /> {compact(v)}
            </span>
          );
        })}
      </span>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">HIDEOUT</h1>
          <p className="text-xs text-text-muted">
            {hideout.district.name} · runs {goodMeta[racket].label.toLowerCase()}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/city">
            <MapIcon /> City
          </Link>
        </Button>
      </header>

      {/* Goods */}
      <Card className="grid grid-cols-5 gap-1 p-3">
        {hideout.goods.map((g) => {
          const Icon = goodMeta[g.key].icon;
          const full = stock(g.key) >= hideout.capacity;
          return (
            <div key={g.key} className="flex flex-col items-center gap-0.5 text-center">
              <Icon className={cn("size-4", g.key === racket ? "text-ice" : "text-text-muted")} strokeWidth={1.5} />
              <span className={cn("font-display text-sm font-semibold tabular-nums", full && "text-cash-coin")}>
                {compact(stock(g.key))}
              </span>
              <span className="text-[10px] tabular-nums text-text-muted">
                {g.perHour > 0 ? `+${g.perHour}/h` : goodMeta[g.key].label}
              </span>
            </div>
          );
        })}
      </Card>
      <p className="-mt-2 flex items-center gap-1.5 text-[11px] text-text-muted">
        <Warehouse className="size-3" /> Stash holds {compact(hideout.capacity)} of each good
      </p>

      {/* Construction */}
      {queue && (
        <Card className="flex flex-col gap-3 border-ice/30 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Under construction</span>
            <span className="flex items-center gap-1 font-mono text-sm tabular-nums text-ice">
              <Clock className="size-3.5" />
              {formatDuration((Date.parse(queue.finishesAt) - now) / 1000)}
            </span>
          </div>
          <p className="font-display text-sm font-semibold tracking-tight">
            {buildingLabel[queue.building]} → level {queue.targetLevel}
          </p>
          <Progress
            value={Math.min(
              100,
              ((now - Date.parse(queue.startedAt)) / (Date.parse(queue.finishesAt) - Date.parse(queue.startedAt))) * 100
            )}
          />
        </Card>
      )}

      {/* Slots */}
      <section aria-label="Buildings" className="flex flex-col gap-3">
        {Array.from({ length: SLOTS }, (_, slot) => {
          const b = bySlot.get(slot);
          if (b) {
            const info = nextLevelInfo(b.building, b.level);
            const capped = b.building !== "headquarters" && b.level >= hqLevel;
            const building = queue?.slot === slot;
            return (
              <Card key={slot} className="flex items-center gap-3 p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated font-display text-sm font-bold tabular-nums">
                  {b.level}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-display text-sm font-semibold tracking-tight">{buildingLabel[b.building]}</p>
                  {info ? (
                    <div className="flex flex-col gap-0.5">
                      <CostLine cost={info.cost} />
                      <span className="text-[11px] text-text-muted">{formatDuration(info.seconds)}</span>
                    </div>
                  ) : (
                    <span className="text-xs text-text-muted">Max level</span>
                  )}
                </div>
                {building ? (
                  <Badge variant="ice">Building</Badge>
                ) : capped ? (
                  <Badge>
                    <Lock className="size-3" /> HQ {hqLevel + 1}
                  </Badge>
                ) : (
                  info && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!!queue || !info.affordable || busySlot !== null}
                      onClick={() => build(slot)}
                    >
                      <Hammer /> Upgrade
                    </Button>
                  )
                )}
              </Card>
            );
          }
          // Offer new buildings in the first empty lot only; one choice list is enough.
          if (unbuilt.length === 0 || slot !== firstEmpty) return null;
          return (
            <Card key={slot} className="flex flex-col gap-3 border-dashed p-4">
              <span className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                <Plus className="size-3" /> New building · lot {slot}
              </span>
              <div className="flex flex-col gap-2">
                {unbuilt.map((spec) => {
                  const info = nextLevelInfo(spec.key, 0);
                  if (!info) return null;
                  return (
                    <div key={spec.key} className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{buildingLabel[spec.key]}</p>
                        <p className="text-[11px] text-text-muted">{spec.description}</p>
                        <CostLine cost={info.cost} />
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!!queue || !info.affordable || busySlot !== null}
                        onClick={() => build(slot, spec.key)}
                      >
                        Build
                      </Button>
                    </div>
                  );
                })}
              </div>
            </Card>
          );
        })}
      </section>
    </main>
  );
}
