"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crown, Flag, MessagesSquare, Swords, Users } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getTurf, moveDistrict } from "@/lib/api";
import type { DistrictStanding, TurfResponse } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Countdown } from "@/components/game/countdown";
import { DistrictWorksCard } from "@/components/game/district-works";
import { GodfatherCard } from "@/components/game/godfather-card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { dateFa, dateTimeFa, districtName, num, signed } from "@/lib/fa";

const toman = new Intl.NumberFormat("fa-IR");

const outcomeMeta = {
  WON: { variant: "success", label: "محله‌ت شهر رو گرفت!" },
  LOST: { variant: "combat", label: "محله‌ت دیشب باخت" },
  REFUNDED: { variant: "default", label: "جنگی نشد، سکه‌هات برگشت" },
} as const;

export default function CityPage() {
  const router = useRouter();
  const [turf, setTurf] = React.useState<TurfResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [moveTarget, setMoveTarget] = React.useState<DistrictStanding | null>(null);
  const [moving, setMoving] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTurf(await getTurf());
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

  async function confirmMove() {
    if (!moveTarget) return;
    setMoving(true);
    try {
      await moveDistrict(moveTarget.id);
      toast.success(`خانواده‌ت رفت ${districtName(moveTarget.name)}`);
      setMoveTarget(null);
      await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "اسباب‌کشی نشد. دوباره امتحان کن.");
    } finally {
      setMoving(false);
    }
  }

  if (loading && !turf) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </main>
    );
  }

  if (error || !turf) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const lastBy = new Map(turf.lastWar.map((r) => [r.districtId, r]));
  const controller = turf.lastWar.find((r) => r.won);
  const myDistrict = turf.districts.find((d) => d.id === turf.me.districtId);
  const totalStake = turf.fightStakeCoins + turf.stakeCoins;
  const moveLocked = turf.me.moveAvailableAt !== null;
  const latest = turf.me.latest;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">شهر</h1>
          <p className="text-xs text-text-muted">
            {controller ? `فعلاً شهر دست ${districtName(controller.districtName)}ه` : "هنوز شهر دست هیچ محله‌ای نیست"}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/messages?tab=family">
            <MessagesSquare /> گپ محله
          </Link>
        </Button>
      </header>

      {/* Tonight's war */}
      <Card className="flex flex-col gap-3 border-combat/30 p-4">
        <div className="flex items-center justify-between">
          <Countdown label="تا جنگ محله‌ها، نصفه‌شب" />
          <Swords className="size-5 text-combat" strokeWidth={1.5} />
        </div>
        <p className="text-sm text-text-muted">
          امشب کل محله‌ت با هم می‌جنگه، مثل یه خانواده. تو امشب{" "}
          <span className="font-semibold text-cash-coin tabular-nums">{num(totalStake)} سکه</span>{" "}
          <span className="tabular-nums">(حدود {toman.format(totalStake * turf.coinValueToman)} تومن)</span> وسط می‌ذاری:{" "}
          {num(turf.fightStakeCoins)} تا برای دعوای خودت، {num(turf.stakeCoins)} تا برای محله‌ت. محله‌ای که بیشتر ببره، سکه‌های
          همه رو بین خودش تقسیم می‌کنه؛ بقیه سکه‌شون رو می‌بازن.
        </p>
        <Button asChild size="lg">
          <Link href="/battle">
            <Swords /> برای امشب آماده شو
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/war">جدول زنده‌ی جنگ و حساب‌کشی‌ها</Link>
        </Button>
      </Card>

      <GodfatherCard />

      <DistrictWorksCard key={turf.me.districtId} />

      {latest?.outcome && (
        <Card className="flex items-center gap-3 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
            <Flag className="size-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">دیشب • {dateFa(latest.night)}</p>
            <p className="font-display text-sm font-semibold tracking-tight">{outcomeMeta[latest.outcome].label}</p>
          </div>
          <Badge variant={outcomeMeta[latest.outcome].variant}>
            {latest.outcome === "WON" ? signed(latest.payout - latest.stake) : latest.outcome === "LOST" ? signed(-latest.stake) : "۰"}
          </Badge>
        </Card>
      )}

      {/* Map */}
      <section aria-label="Districts" className="grid grid-cols-2 gap-3">
        {[...turf.districts]
          .sort((a, b) => a.y - b.y || a.x - b.x)
          .map((d) => {
            const last = lastBy.get(d.id);
            const mine = d.id === turf.me.districtId;
            const Icon = goodMeta[d.racket].icon;
            return (
              <Card
                key={d.id}
                className={cn("flex flex-col gap-2 p-3", mine && "border-ice/40 bg-ice/5", last?.won && "border-cash-coin/40")}
              >
                <div className="flex items-start justify-between gap-1">
                  <p className="font-display text-sm font-semibold leading-tight tracking-tight">{districtName(d.name)}</p>
                  {last?.won && <Crown className="size-4 shrink-0 text-cash-coin" />}
                </div>
                <span className="flex items-center gap-1 text-[11px] text-text-muted">
                  <Icon className="size-3" /> کار محله: {goodMeta[d.racket].label}
                </span>
                <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-text-muted">
                  <dt>خانواده‌ها</dt>
                  <dd className="text-end text-text-primary">{num(d.families)}</dd>
                  <dt>امشب می‌جنگن</dt>
                  <dd className="text-end text-text-primary">{num(d.lockedTonight)}</dd>
                  <dt>شب‌های برده</dt>
                  <dd className="text-end text-text-primary">{num(d.nightsWon)}</dd>
                  {last && (
                    <>
                      <dt>درصد برد دیشب</dt>
                      <dd className="text-end text-text-primary">{num(Math.round(last.scoreMilli / 10))}٪</dd>
                    </>
                  )}
                </dl>
                {mine ? (
                  <Badge variant="ice" className="self-start">
                    <Users className="size-3" /> خونه‌ی خودت
                  </Badge>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={moveLocked}
                    onClick={() => setMoveTarget(d)}
                  >
                    بیا اینجا
                  </Button>
                )}
              </Card>
            );
          })}
      </section>
      {moveLocked && turf.me.moveAvailableAt && (
        <p className="-mt-1 text-center text-[11px] text-text-muted">
          از {dateTimeFa(turf.me.moveAvailableAt)} دوباره می‌تونی اسباب‌کشی کنی
        </p>
      )}

      {/* Last war standings */}
      {turf.lastWar.length > 0 && (
        <Card className="divide-y divide-border overflow-hidden">
          <p className="px-4 py-3 text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            جنگ محله‌ها • {dateFa(turf.lastWar[0].night)}
          </p>
          {turf.lastWar.map((r) => (
            <div key={r.districtId} className={cn("flex items-center gap-3 px-4 py-3", r.districtId === myDistrict?.id && "bg-ice/5")}>
              <span className="w-6 text-center font-display text-sm font-bold tabular-nums">{num(r.rank)}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{districtName(r.districtName)}</p>
                <p className="text-[11px] tabular-nums text-text-muted">
                  {num(r.fighters)} نفر جنگیدن • {num(r.wins)} برد، {num(r.losses)} باخت، {num(r.draws)} مساوی
                </p>
              </div>
              {r.won ? (
                <Badge variant="gold">نفری {num(r.payoutEach)} سکه</Badge>
              ) : (
                <span className="text-xs tabular-nums text-text-muted">{num(Math.round(r.scoreMilli / 10))}٪</span>
              )}
            </div>
          ))}
        </Card>
      )}

      <Dialog open={moveTarget !== null} onOpenChange={(open) => !open && setMoveTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>بریم {moveTarget ? districtName(moveTarget.name) : ""}؟</DialogTitle>
            <DialogDescription>
              از جنگ بعدی، خانواده‌ت برای {moveTarget ? districtName(moveTarget.name) : ""} می‌جنگه و به جای جنس الانت،{" "}
              {moveTarget ? goodMeta[moveTarget.racket].label : ""} درمیاره. هفته‌ای فقط یه بار می‌تونی اسباب‌کشی کنی.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost">نه، همین‌جا می‌مونم</Button>
            </DialogClose>
            <Button onClick={confirmMove} disabled={moving}>
              {moving ? "داریم اسباب‌کشی می‌کنیم…" : "آره، بریم"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
