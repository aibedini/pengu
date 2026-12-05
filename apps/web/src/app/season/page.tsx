"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Crown, Swords, Trophy } from "lucide-react";

import { ApiError, getSeason } from "@/lib/api";
import type { LeaguePlacement, SeasonResponse } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { leagueName, num } from "@/lib/fa";

function placementText(p: LeaguePlacement) {
  return p.league === "GODFATHER" ? leagueName.GODFATHER : `${leagueName[p.league]} ${num(p.division)}`;
}

export default function SeasonPage() {
  const router = useRouter();
  const [data, setData] = React.useState<SeasonResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);

  const load = React.useCallback(async () => {
    try {
      setData(await getSeason());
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
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </main>
    );
  }

  const p = data.placement;
  const span = p.nextAt > 0 ? p.nextAt - p.floorAt : 1;
  const progress = p.nextAt > 0 ? ((data.me.points - p.floorAt) / span) * 100 : 100;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">لیگ</h1>
          <p className="text-xs text-text-muted">
            فصل {num(data.season)} • {num(data.nightsLeft)} شب مونده
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/battle">
            <Swords /> دعوا
          </Link>
        </Button>
      </header>

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
            {p.league === "GODFATHER" ? <Crown className="size-5" strokeWidth={1.5} /> : <Trophy className="size-5" strokeWidth={1.5} />}
          </span>
          <div className="flex-1">
            <p className="font-display text-lg font-semibold">{placementText(p)}</p>
            <p className="text-xs text-text-muted tabular-nums">
              {num(data.me.points)} امتیاز • رتبه‌ی {num(data.me.rank)} • {num(data.me.wins)} برد، {num(data.me.losses)} باخت
            </p>
          </div>
        </div>
        <Progress value={Math.max(0, Math.min(100, progress))} />
        <p className="text-xs text-text-muted">
          {p.nextAt > 0
            ? `${num(p.nextAt - data.me.points)} امتیاز دیگه تا بخش بعدی`
            : "بالای جدولی! ۱۰۰ نفر اول شهر می‌شن پدرخوانده."}
        </p>
      </Card>
      <p className="text-xs text-text-muted">
        هر برد شبانه ۲۰ تا ۳۰ امتیاز میاره و هر باخت ۱۵ تا ۲۵ تا کم می‌کنه، بسته به اینکه حریفت چقدر قوی بوده. اول هر فصل امتیازت نصف می‌شه، صفر نمی‌شه.
      </p>

      <section aria-label="جدول فصل" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">بالای جدول</span>
        {data.top.length === 0 ? (
          <Card className="p-4 text-sm text-text-muted">هنوز هیچ‌کس این فصل دعوا نکرده.</Card>
        ) : (
          data.top.map((t) => (
            <Card key={t.username} className="flex items-center gap-3 p-3 text-sm">
              <span className="w-6 text-center font-display tabular-nums">{num(t.rank)}</span>
              <span className="flex-1 truncate">{t.username}</span>
              <span className="text-xs text-text-muted">{placementText(t.placement)}</span>
              <span className="w-12 text-end font-display tabular-nums">{num(t.points)}</span>
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
