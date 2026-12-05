"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, Home, Lock, Plus, Truck, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, foundHideout, getHideout, getHideouts, getTurf, selectHideout, transferGoods } from "@/lib/api";
import type { DistrictStanding, Expansion, GoodKey, Hideout } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { compact, goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { digitsOnly, districtName, num, techName } from "@/lib/fa";

const goods: GoodKey[] = ["fish", "ice", "pearls", "contraband", "arms"];

export default function HideoutsPage() {
  const router = useRouter();
  const [exp, setExp] = React.useState<Expansion | null>(null);
  const [active, setActive] = React.useState<Hideout | null>(null);
  const [districts, setDistricts] = React.useState<DistrictStanding[]>([]);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [district, setDistrict] = React.useState<number | null>(null);
  const [name, setName] = React.useState("");
  const [good, setGood] = React.useState<GoodKey>("fish");
  const [amount, setAmount] = React.useState("100");

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [e, h, t] = await Promise.all([getHideouts(), getHideout(), getTurf()]);
      setExp(e);
      setActive(h);
      setDistricts(t.districts);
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

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      toast.success(success);
      await refetch();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "یه مشکلی پیش اومد. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !exp) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  if (error || !exp || !active) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const owned = new Set(exp.hideouts.map((h) => h.districtId));
  const others = exp.hideouts.filter((h) => !h.active);
  const free = districts.filter((d) => !owned.has(d.id));
  const n = Math.max(0, Math.floor(Number(amount) || 0));
  const have = active.goods.find((g) => g.key === good)?.amount ?? 0;
  const fee = Math.ceil((n * exp.transferFeePct) / 100);
  const racketLabel = goodMeta[active.district.racket].label;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">مخفیگاه‌هات</h1>
          <p className="text-xs text-text-muted">
            {num(exp.hideouts.length)} از {num(exp.max)} • تیم تو تو جنگ محله‌ها، محله‌ی خونه‌ته
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/hideout">
            <Warehouse /> مخفیگاه
          </Link>
        </Button>
      </header>

      <section aria-label="مخفیگاه‌هات" className="flex flex-col gap-2">
        {exp.hideouts.map((h) => (
          <Card key={h.id} className={cn("flex items-center gap-3 p-4", h.active && "border-ice/40")}>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
              {h.isHome ? <Home className="size-4" strokeWidth={1.5} /> : <Warehouse className="size-4" strokeWidth={1.5} />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold tracking-tight">{h.name}</p>
              <p className="truncate text-[11px] text-text-muted">
                {districtName(h.districtName)} • {goodMeta[h.racket].label} • ساختمان اصلی سطح {num(h.headquarters)}
                {h.isHome ? " • خونه" : ""}
              </p>
            </div>
            {h.active ? (
              <Badge variant="ice">
                <Check className="size-3" /> الان اینجایی
              </Badge>
            ) : (
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(() => selectHideout(h.id), `رفتی ${h.name}`)}>
                برو اونجا
              </Button>
            )}
          </Card>
        ))}
      </section>

      {others.length > 0 && (
        <section aria-label="فرستادن جنس" className="flex flex-col gap-2">
          <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
            فرستادن جنس از {active.name}
          </span>
          <Card className="flex flex-col gap-3 p-4">
            <div className="flex flex-wrap gap-2">
              {goods.map((g) => (
                <Button key={g} size="sm" variant={g === good ? "primary" : "secondary"} onClick={() => setGood(g)}>
                  {goodMeta[g].label}
                </Button>
              ))}
            </div>
            <Input inputMode="numeric" min={1} value={amount} onChange={(e) => setAmount(digitsOnly(e.target.value))} aria-label="چند تا" />
            <p className="text-xs text-text-muted tabular-nums">
              {compact(have)} تا داری. {num(exp.transferFeePct)}٪ تو راه از دست می‌ره، پس {num(n - fee)} تا می‌رسه.
            </p>
            {others.map((h) => (
              <Button
                key={h.id}
                disabled={busy || n < 1 || n > have}
                onClick={() => run(() => transferGoods(h.id, { [good]: n }), `فرستادی به ${h.name}`)}
              >
                <Truck /> بفرست به {h.name}
              </Button>
            ))}
          </Card>
        </section>
      )}

      {exp.hideouts.length < exp.max && (
        <section aria-label="مخفیگاه دوم" className="flex flex-col gap-2">
          <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">یه مخفیگاه دوم بزن</span>
          <Card className="flex flex-col gap-3 p-4">
            <p className="text-sm text-text-muted">
              تو یه محله‌ی دیگه شعبه بزن تا جنس اونجا رو هم داشته باشی. لازمه ساختمان اصلی خونه‌ت سطح{" "}
              {num(exp.minHeadquarters)} باشه و ترفند «{techName("franchise")}» رو یاد گرفته باشی. خرجش{" "}
              {compact(exp.cost.fish ?? 0)} ماهی و {compact(exp.cost.racket ?? 0)} {racketLabel}ه که از همین مخفیگاه برداشته می‌شه.
            </p>
            {!exp.canFound ? (
              <div className="flex items-center justify-between gap-3">
                <Badge variant="default">
                  <Lock className="size-3" /> هنوز نه
                </Badge>
                <Button asChild size="sm" variant="secondary">
                  <Link href="/research">
                    ترفندها <ArrowRight />
                  </Link>
                </Button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {free.map((d) => (
                    <Button key={d.id} size="sm" variant={district === d.id ? "primary" : "secondary"} onClick={() => setDistrict(d.id)}>
                      {districtName(d.name)} • {goodMeta[d.racket].label}
                    </Button>
                  ))}
                </div>
                <Input placeholder="اسمش (اگه خواستی)" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} />
                <Button
                  disabled={busy || district === null}
                  onClick={() => district !== null && run(() => foundHideout(district, name), "مخفیگاه تازه‌ت آماده‌ست!")}
                >
                  <Plus /> بزن بریم
                </Button>
              </>
            )}
          </Card>
        </section>
      )}
    </main>
  );
}
