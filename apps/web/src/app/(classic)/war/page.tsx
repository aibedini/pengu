"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Crown, Flame, Shield, Swords, X } from "lucide-react";

import { ApiError, answerRevenge, getRivalries, getTurfLive } from "@/lib/api";
import type { Rivalry, TurfLive } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { districtName, num } from "@/lib/fa";

const POLL_MS = 5000;

const rivalryStatus: Record<Rivalry["status"], string> = {
  PENDING: "منتظر جواب",
  ACCEPTED: "قبول شد، شب بعد",
  DECLINED: "قبول نکرد",
  USED: "دعوا شد",
  EXPIRED: "تموم شد",
};

export default function WarPage() {
  const router = useRouter();
  const [live, setLive] = React.useState<TurfLive | null>(null);
  const [rivals, setRivals] = React.useState<Rivalry[] | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [l, r] = await Promise.all([getTurfLive(), getRivalries()]);
      setLive(l);
      setRivals(r.rivalries);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, POLL_MS);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(timer);
    };
  }, [load]);

  async function answer(id: string, accept: boolean) {
    setBusy(id);
    try {
      await answerRevenge(id, accept);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    } finally {
      setBusy(null);
    }
  }

  if (error && !live) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }
  if (!live || !rivals) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  const ranked = [...live.districts].filter((d) => d.fighters > 0).sort((a, b) => b.weightMilli - a.weightMilli);
  const holder = live.weeklyHolder && live.districts.find((d) => d.districtId === live.weeklyHolder?.districtId);

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">شب جنگ</h1>
          <p className="text-xs text-text-muted">
            {live.night === "" ? "هنوز هیچ جنگی نشده" : live.settled ? "جنگ دیشب تموم شد" : "جنگ در جریانه، هر چند ثانیه تازه می‌شه"}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/city">
            <Swords /> شهر
          </Link>
        </Button>
      </header>

      {holder && live.weeklyHolder && (
        <Card className="flex items-center gap-3 border-cash-coin/30 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
            <Crown className="size-5" strokeWidth={1.5} />
          </span>
          <p className="text-sm">
            این هفته شهر دست <span className="font-semibold">{districtName(holder.name)}</span>ه.{" "}
            <span className="text-text-muted">{num(live.weeklyHolder.nightsWon)} شب از ۷ شب آخر رو برده.</span>
          </p>
        </Card>
      )}

      <section aria-label="جدول محله‌ها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">محله‌ها</span>
        {ranked.length === 0 ? (
          <Card className="p-4 text-sm text-text-muted">هنوز کسی برای محله‌ش دعوا نکرده.</Card>
        ) : (
          ranked.map((d, i) => (
            <Card key={d.districtId} className="flex flex-col gap-2 p-3">
              <div className="flex items-center gap-3 text-sm">
                <span className="w-5 text-center font-display tabular-nums">{num(i + 1)}</span>
                <span className="flex-1 font-semibold">{districtName(d.name)}</span>
                <span className="font-display tabular-nums">{num(Math.round(d.weightMilli / 1000))} امتیاز</span>
              </div>
              <p className="text-xs text-text-muted tabular-nums">
                {num(d.fought)} از {num(d.fighters)} دعوا شده • {num(d.wins)} برد، {num(d.draws)} مساوی، {num(d.losses)} باخت
              </p>
              {d.frontLine > 0 && (
                <p className="flex items-center gap-1 text-xs text-combat">
                  <Shield className="size-3.5" /> {num(d.frontLine)} نفر خط مقدم، نتیجه‌شون دو برابر حساب می‌شه
                </p>
              )}
            </Card>
          ))
        )}
      </section>
      <p className="text-xs leading-relaxed text-text-muted">
        هر برد ۱ امتیاز، هر مساوی ۰٫۶ و هر باخت ۰٫۳ امتیاز داره. پنج دعواکن قوی هر محله خط مقدم‌ان و امتیازشون دو برابره. محله‌ی برنده
        سکه‌ها رو به همین نسبت بین دعواکن‌هاش پخش می‌کنه.
      </p>

      <section aria-label="حساب‌کشی‌ها" className="flex flex-col gap-2">
        <span className="flex items-center gap-1 text-[11px] font-medium tracking-[0.16em] text-text-muted">
          <Flame className="size-3.5" /> حساب‌کشی‌ها
        </span>
        {error && <p className="text-sm text-danger">{error.message}</p>}
        {rivals.length === 0 ? (
          <Card className="p-4 text-sm text-text-muted">
            اگه یه شب باختی، از صفحه‌ی نتیجه می‌تونی از حریفت بخوای دوباره باهات دعوا کنه.
          </Card>
        ) : (
          rivals.map((r) => (
            <Card key={r.id} className="flex flex-col gap-2 p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="flex-1">
                  {r.incoming ? `${r.challenger} ازت حساب‌کشی می‌خواد` : `از ${r.target} حساب‌کشی خواستی`}
                </span>
                <span className="text-xs text-text-muted">{rivalryStatus[r.status]}</span>
              </div>
              {r.incoming && r.status === "PENDING" && (
                <div className="flex gap-2">
                  <Button size="sm" variant="combat" disabled={busy === r.id} onClick={() => answer(r.id, true)}>
                    <Check /> قبوله
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy === r.id} onClick={() => answer(r.id, false)}>
                    <X /> نه
                  </Button>
                </div>
              )}
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
