"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Award, Crown, Fish, Gift, Swords, Trophy } from "lucide-react";

import { ApiError, claimSeasonReward, getSeason } from "@/lib/api";
import type { LeaguePlacement, SeasonReward, SeasonResponse } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { badgeName, leagueName, num } from "@/lib/fa";

function placementText(p: LeaguePlacement) {
  return p.league === "GODFATHER" ? leagueName.GODFATHER : `${leagueName[p.league]} ${num(p.division)}`;
}

function ClaimCard({ reward, onClaimed }: { reward: SeasonReward; onClaimed: () => void }) {
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  async function claim() {
    setBusy(true);
    setError(null);
    try {
      await claimSeasonReward(reward.season);
      onClaimed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "اینترنتت قطع شد. دوباره امتحان کن.");
      setBusy(false);
    }
  }
  return (
    <Card className="flex flex-col gap-3 border-cash-coin/40 bg-cash-coin/5 p-4">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
          <Gift className="size-5" strokeWidth={1.5} />
        </span>
        <div className="flex-1">
          <p className="font-display text-lg font-semibold">جایزه‌ی فصل {num(reward.season)} منتظرته!</p>
          <p className="text-xs text-text-muted">
            فصل رو تو لیگ {badgeName(reward.badge)} تموم کردی، رتبه‌ی {num(reward.rank)}.
          </p>
        </div>
      </div>
      <p className="text-sm tabular-nums">
        {num(reward.fish)} ماهی و {num(reward.xp)} تجربه، به‌اضافه‌ی نشان «{badgeName(reward.badge)}» برای همیشه.
      </p>
      {error && <p className="text-sm text-danger">{error}</p>}
      <Button onClick={claim} disabled={busy}>
        <Gift /> بگیرش
      </Button>
    </Card>
  );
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

  const unclaimed = data.rewards.filter((r) => r.claimedAt === null);
  const badges = data.rewards;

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

      {unclaimed.map((r) => (
        <ClaimCard key={r.season} reward={r} onClaimed={load} />
      ))}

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

      <Card className="flex flex-col gap-2 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Fish className="size-4 text-ice" /> اگه فصل امشب تموم بشه
        </p>
        {data.ifEndedNow ? (
          <p className="text-sm text-text-muted tabular-nums">
            {num(data.ifEndedNow.fish)} ماهی و {num(data.ifEndedNow.xp)} تجربه می‌گیری، با نشان «{badgeName(data.ifEndedNow.badge)}».
            بخش بالاتر یعنی جایزه‌ی بیشتر.
          </p>
        ) : (
          <p className="text-sm text-text-muted">
            هنوز {num(data.fightsToQualify)} دعوای شبانه‌ی دیگه لازم داری تا آخر فصل جایزه بگیری.
          </p>
        )}
        <div className="grid grid-cols-5 gap-1 pt-1 text-center text-[11px]">
          {data.rewardTable.map((row) => (
            <div
              key={row.league}
              className={`rounded-lg border p-1.5 ${row.league === p.league ? "border-cash-coin/50 bg-cash-coin/10" : "border-border"}`}
            >
              <p className="font-medium">{leagueName[row.league]}</p>
              <p className="tabular-nums text-text-muted">{num(row.fish)}</p>
            </div>
          ))}
        </div>
        <p className="text-[11px] text-text-muted">عددها ماهیِ بخش ۳ هر لیگه. بخش ۲ یه‌چهارم و بخش ۱ نصف بیشتر می‌گیره. سکه جایزه نمی‌دیم.</p>
      </Card>

      {badges.length > 0 && (
        <section aria-label="نشان‌های فصل" className="flex flex-col gap-2">
          <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">نشان‌هات</span>
          <div className="flex flex-wrap gap-2">
            {badges.map((b) => (
              <span
                key={b.season}
                className="flex items-center gap-1 rounded-full border border-cash-coin/40 bg-cash-coin/10 px-3 py-1 text-xs"
              >
                <Award className="size-3.5 text-cash-coin" /> فصل {num(b.season)}: {badgeName(b.badge)}
              </span>
            ))}
          </div>
        </section>
      )}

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
