"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Clock, Hammer, Lightbulb, Lock, HardHat, Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getHideout, upgradeBuilding } from "@/lib/api";
import type { BuildingKey, BuildingRequirement, GoodKey, Hideout, HideoutOption } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { buildingIcon, buildingLabel, compact, formatDuration, goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { buildingAbout, buildingEffect, districtName, num, techName as faTechName } from "@/lib/fa";

/** Lots in a hideout; lot 0 is always the headquarters. Matches hideout.MaxSlot. */
const SLOTS = 12;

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

function costEntries(cost: Record<string, number>): [GoodKey, number][] {
  return Object.entries(cost) as [GoodKey, number][];
}

function requirementText(r: BuildingRequirement) {
  return `${buildingLabel[r.building]} سطح ${num(r.level)}`;
}

export default function HideoutPage() {
  const router = useRouter();
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [fetchedAt, setFetchedAt] = React.useState(0);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busySlot, setBusySlot] = React.useState<number | null>(null);
  const [openLot, setOpenLot] = React.useState<number | null>(null);
  const now = useNow();

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const h = await getHideout();
      setHideout(h);
      setFetchedAt(clientNow());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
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
      setOpenLot(null);
      toast.success(`بنّاها رفتن سراغ ${buildingLabel[h.queue?.building ?? building ?? "headquarters"]}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "ساختن شروع نشد. دوباره امتحان کن.");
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

  if (error || !hideout) {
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
  const knowhow = hideout.knowhow.amount + hideout.knowhow.perHour * elapsedH;
  const bySlot = new Map(hideout.options.filter((o) => o.slot !== null).map((o) => [o.slot as number, o]));
  const unbuilt = hideout.options.filter((o) => o.level === 0);
  const queue = hideout.queue;
  const affordable = (o: HideoutOption) => !!o.next && costEntries(o.next.cost).every(([k, v]) => stock(k) >= v);
  const canBuild = (o: HideoutOption) =>
    !queue &&
    busySlot === null &&
    !!o.next &&
    !o.needsHeadquarters &&
    !o.needsTech &&
    o.missing.length === 0 &&
    affordable(o);
  const isLocked = (o: HideoutOption) => o.needsTech || o.missing.length > 0;
  const firstEmpty = Array.from({ length: SLOTS }, (_, i) => i).find((i) => !bySlot.has(i) && queue?.slot !== i);
  const opened = openLot === null ? null : (bySlot.get(openLot) ?? null);

  function costLine(option: HideoutOption) {
    if (!option.next) return <span className="text-xs text-text-muted">به آخرین سطح رسیده</span>;
    return (
      <span className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums text-text-muted">
        {costEntries(option.next.cost).map(([k, v]) => {
          const Icon = goodMeta[k].icon;
          return (
            <span key={k} className={cn("inline-flex items-center gap-1", stock(k) < v && "text-danger")}>
              <Icon className="size-3" /> {compact(v)}
            </span>
          );
        })}
        <span className="inline-flex items-center gap-1">
          <Clock className="size-3" /> {formatDuration(option.next.buildSeconds)}
        </span>
      </span>
    );
  }

  const techName = (key: string) => faTechName(key, hideout.techs.find((t) => t.key === key)?.name ?? key);

  /** Why the next level cannot start yet, or null when only stock or the queue matter. */
  function blocker(o: HideoutOption): string | null {
    if (!o.next) return "به آخرین سطح رسیده";
    if (o.needsTech && o.tech) return `اول ترفند «${techName(o.tech)}» رو یاد بگیر`;
    if (o.missing.length > 0) return `اول اینا رو لازم داری: ${o.missing.map(requirementText).join("، ")}`;
    if (o.needsHeadquarters) return `اول ساختمان اصلی رو برسون به سطح ${num(o.next.level)}`;
    return null;
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">مخفیگاه</h1>
          <p className="text-xs text-text-muted">
            <Link href="/hideouts" className="underline-offset-2 hover:underline">
              {hideout.name}
              {hideout.isHome ? " (خونه)" : ""}
            </Link>{" "}
            • {districtName(hideout.district.name)} • کارش {goodMeta[racket].label}ه
          </p>
        </div>
        <div className="flex gap-1">
          <Button asChild variant="ghost" size="sm">
            <Link href="/research">
              <Lightbulb /> ترفندها
            </Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/crew">
              <HardHat /> نیروها
            </Link>
          </Button>
        </div>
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
                {g.perHour > 0 ? `ساعتی ${num(g.perHour)}` : goodMeta[g.key].label}
              </span>
            </div>
          );
        })}
      </Card>
      <p className="-mt-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-text-muted">
        <span className="flex items-center gap-1.5">
          <Warehouse className="size-3" /> انبار از هر جنس {compact(hideout.capacity)} تا جا داره
        </span>
        <Link href="/research" className="flex items-center gap-1.5 tabular-nums hover:text-text-primary">
          <Lightbulb className="size-3" /> {compact(knowhow)} فوت‌وفن
          {hideout.knowhow.perHour > 0 && ` • ساعتی ${num(hideout.knowhow.perHour)}`}
        </Link>
      </p>

      {/* Construction */}
      {queue && (
        <Card className="flex flex-col gap-3 border-ice/30 p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">در حال ساخت</span>
            <span className="flex items-center gap-1 font-mono text-sm tabular-nums text-ice">
              <Clock className="size-3.5" />
              {formatDuration((Date.parse(queue.finishesAt) - now) / 1000)}
            </span>
          </div>
          <p className="font-display text-sm font-semibold tracking-tight">
            {buildingLabel[queue.building]} ← سطح {num(queue.targetLevel)}
          </p>
          <Progress
            value={Math.min(
              100,
              ((now - Date.parse(queue.startedAt)) / (Date.parse(queue.finishesAt) - Date.parse(queue.startedAt))) * 100
            )}
          />
        </Card>
      )}

      {/* Lots */}
      <section aria-label="زمین‌ها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
          زمین‌ها • {num(bySlot.size)} از {num(SLOTS)} ساخته شده
        </span>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {Array.from({ length: SLOTS }, (_, slot) => {
            const o = bySlot.get(slot);
            const underway = queue?.slot === slot;
            if (!o) {
              const ready = slot === firstEmpty && unbuilt.some(canBuild);
              return (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setOpenLot(slot)}
                  className="flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border border-dashed border-border p-3 text-text-muted transition-colors hover:border-ice/50 hover:text-text-primary"
                >
                  <Plus className="size-5" strokeWidth={1.5} />
                  <span className="text-xs">{underway ? "دارن پی می‌کنن" : "زمین خالی"}</span>
                  {ready && !underway && <span className="size-1.5 rounded-full bg-ice" aria-label="یه چیزی می‌شه ساخت" />}
                </button>
              );
            }
            const Icon = buildingIcon[o.building];
            return (
              <button
                key={slot}
                type="button"
                onClick={() => setOpenLot(slot)}
                className={cn(
                  "relative flex min-h-24 flex-col items-start gap-2 rounded-2xl border border-border bg-surface p-3 text-start transition-colors hover:border-ice/50",
                  underway && "border-ice/50"
                )}
              >
                <span className="flex w-full items-center justify-between">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
                    <Icon className="size-5" strokeWidth={1.5} />
                  </span>
                  <Badge variant={underway ? "ice" : "default"} className="tabular-nums">
                    {underway ? <Hammer className="size-3" /> : null}
                    سطح {num(o.level)}
                  </Badge>
                </span>
                <span className="font-display text-sm font-semibold tracking-tight">{buildingLabel[o.building]}</span>
                {canBuild(o) && <span className="absolute end-3 bottom-3 size-1.5 rounded-full bg-ice" aria-label="می‌شه بالا برد" />}
              </button>
            );
          })}
        </div>
      </section>

      <Sheet open={openLot !== null} onOpenChange={(open) => !open && setOpenLot(null)}>
        <SheetContent>
          {openLot !== null && opened && (
            <>
              <SheetHeader>
                <SheetTitle>
                  {buildingLabel[opened.building]} • سطح {num(opened.level)}
                </SheetTitle>
                <SheetDescription>{buildingAbout[opened.building] ?? opened.description}</SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5 pt-0">
                <Card className="flex flex-col gap-1 p-4">
                  <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">چی بهت می‌ده</span>
                  <p className="text-sm">{buildingEffect[opened.building] ?? opened.effect}</p>
                </Card>
                {opened.next && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
                      خرج سطح {num(opened.next.level)}
                    </span>
                    {costLine(opened)}
                  </div>
                )}
                {blocker(opened) ? (
                  <Badge className="self-start">
                    <Lock className="size-3" /> {blocker(opened)}
                  </Badge>
                ) : queue?.slot === openLot ? (
                  <Badge variant="ice" className="self-start">
                    در حال ساخت
                  </Badge>
                ) : (
                  <Button disabled={!canBuild(opened)} onClick={() => build(openLot)}>
                    <Hammer /> {queue ? "بنّاها سر یه کار دیگه‌ن" : affordable(opened) ? "ببرش بالا" : "جنس کافی نداری"}
                  </Button>
                )}
              </div>
            </>
          )}
          {openLot !== null && !opened && (
            <>
              <SheetHeader>
                <SheetTitle>زمین خالی</SheetTitle>
                <SheetDescription>انتخاب کن اینجا چی ساخته بشه. از هر ساختمون فقط یکی می‌تونی داشته باشی.</SheetDescription>
              </SheetHeader>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-5 pt-0">
                {unbuilt.length === 0 && <p className="text-sm text-text-muted">همه‌ی ساختمون‌ها رو ساختی!</p>}
                {[...unbuilt]
                  .sort((a, b) => Number(isLocked(a)) - Number(isLocked(b)))
                  .map((o) => {
                    const Icon = buildingIcon[o.building];
                    const locked = isLocked(o);
                    return (
                      <Card key={o.building} className={cn("flex flex-col gap-2 p-4", locked && "opacity-70")}>
                        <div className="flex items-start gap-3">
                          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
                            {locked ? <Lock className="size-4" /> : <Icon className="size-5" strokeWidth={1.5} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="font-display text-sm font-semibold tracking-tight">{buildingLabel[o.building]}</p>
                            <p className="text-xs text-text-muted">{buildingEffect[o.building] ?? o.effect}</p>
                          </div>
                        </div>
                        {(o.requires.length > 0 || o.tech) && (
                          <p className="flex flex-wrap gap-x-3 text-[11px] text-text-muted">
                            {o.tech && (
                              <Link
                                href="/research"
                                className={cn("inline-flex items-center gap-1", o.needsTech ? "text-danger" : "text-success")}
                              >
                                {o.needsTech ? <Lock className="size-3" /> : <Check className="size-3" />}
                                ترفند: {techName(o.tech)}
                              </Link>
                            )}
                            {o.requires.map((r) => {
                              const met = !o.missing.some((m) => m.building === r.building);
                              return (
                                <span key={r.building} className={cn("inline-flex items-center gap-1", met ? "text-success" : "text-danger")}>
                                  {met ? <Check className="size-3" /> : <Lock className="size-3" />}
                                  {requirementText(r)}
                                </span>
                              );
                            })}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-3">
                          {costLine(o)}
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={!canBuild(o)}
                            onClick={() => build(openLot, o.building)}
                          >
                            بساز
                          </Button>
                        </div>
                      </Card>
                    );
                  })}
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>
    </main>
  );
}
