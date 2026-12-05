"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  ArrowRight,
  Building2,
  HardHat,
  Check,
  Copy,
  Flame,
  Lightbulb,
  Map as MapIcon,
  Store,
  Swords,
  Trophy,
  Users,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";

import { ApiError, devRunFight, getHome, getMe, getProgress } from "@/lib/api";
import type { HomeResponse, MeResponse, ProgressResponse, Readiness } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Countdown } from "@/components/game/countdown";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { MentorCard } from "@/components/game/mentor-card";
import { MissionsCard } from "@/components/game/missions-card";
import { PenguinRenderer } from "@/components/game/penguin-renderer";
import { WalletBalance } from "@/components/game/wallet-balance";
import { Skeleton } from "@/components/ui/skeleton";
import { dateFa, faDigitsOf, num, rankName } from "@/lib/fa";

const readinessMeta: Record<
  Readiness,
  { variant: "success" | "gold" | "ice" | "combat"; label: string }
> = {
  READY: { variant: "success", label: "آماده‌ای" },
  NEEDS_COINS: { variant: "gold", label: "سکه لازم داری" },
  NEEDS_LOADOUT: { variant: "ice", label: "وسایلت رو بچین" },
  LOCKED: { variant: "combat", label: "قفل شد" },
};

function formatHms(totalSeconds: number) {
  const total = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return faDigitsOf(`${pad(h)}:${pad(m)}:${pad(s)}`);
}

/** Ticking countdown from a server-provided seconds offset. */
function useSecondsCountdown(initialSeconds: number | null) {
  const [left, setLeft] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (initialSeconds === null) return;
    const deadline = Date.now() + initialSeconds * 1000;
    const tick = () => setLeft(Math.max(0, Math.round((deadline - Date.now()) / 1000)));
    const frame = requestAnimationFrame(tick);
    const id = setInterval(tick, 1000);
    return () => {
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [initialSeconds]);

  return left;
}

export default function HomePage() {
  const router = useRouter();
  const [home, setHome] = React.useState<HomeResponse | null>(null);
  const [me, setMe] = React.useState<MeResponse | null>(null);
  const [progress, setProgress] = React.useState<ProgressResponse | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [copied, setCopied] = React.useState(false);
  const [devRunning, setDevRunning] = React.useState(false);

  const marketLeft = useSecondsCountdown(home?.marketRefreshSeconds ?? null);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [homeRes, meRes] = await Promise.all([getHome(), getMe()]);
      setHome(homeRes);
      setMe(meRes);
      // Progress is a bonus panel: a failure here must not block the page.
      getProgress().then(setProgress, () => setProgress(null));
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

  async function copyReferral() {
    if (!me) return;
    try {
      await navigator.clipboard.writeText(me.referral.code);
      setCopied(true);
      toast.success("کد دعوتت کپی شد");
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("کپی نشد. دستی برش دار.");
    }
  }

  async function handleDevRunFight() {
    setDevRunning(true);
    try {
      const result = await devRunFight();
      toast.success(
        `شب ${dateFa(result.night)}: ${num(result.paired)} تا دعوا تموم شد. بریم ببینیم…`
      );
      router.push("/battle");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "دعوای آزمایشی راه نیفتاد"
      );
    } finally {
      setDevRunning(false);
    }
  }

  if (loading && !home) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="aspect-square w-full rounded-2xl" />
        <LoadingState rows={2} />
      </main>
    );
  }

  // /home may 404 while the backend builds it — ErrorState with retry, no crash
  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState
          title="بازی هنوز آماده نشده"
          message={error.message}
          onRetry={refetch}
        />
      </main>
    );
  }

  if (!home) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  const readiness = readinessMeta[home.readiness];

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <WalletBalance balances={home.balances} />

      {/* Rank + streak */}
      {progress && (
        <Link href="/profile">
          <Card className="flex items-center gap-3 p-4 transition-colors duration-200 ease-out-expo hover:border-border-strong">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 font-display text-sm font-bold tabular-nums text-ice">
              {num(progress.level)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="font-display text-sm font-semibold tracking-tight">{rankName[progress.rank.key] ?? progress.rank.title}</p>
              <p className="text-xs text-text-muted">
                {progress.streak.claimedToday
                  ? `${num(progress.streak.current)} روزه پشت سر هم میای`
                  : `جایزه‌ی روز ${num(progress.streak.nextDay)}: ${num(progress.streak.nextFish)} ماهی`}
              </p>
            </div>
            {!progress.streak.claimedToday ? (
              <Badge variant="gold">
                <Flame className="size-3" /> بگیرش
              </Badge>
            ) : (
              <ArrowRight className="size-4 text-text-muted" />
            )}
          </Card>
        </Link>
      )}

      <div className="animate-fade-up">
        <PenguinRenderer layers={home.layers} />
      </div>

      {/* Midnight fight */}
      <Card className="flex items-center justify-between p-4">
        <Countdown label="تا دعوای نصفه‌شب" />
        <Badge variant={readiness.variant}>{readiness.label}</Badge>
      </Card>

      {/* Daily prep */}
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            آمادگی امروز
          </span>
          <span className="font-display text-sm font-semibold tabular-nums">
            {num(home.dailyPrep.completed)} از {num(home.dailyPrep.total)}
          </span>
        </div>
        <Progress
          value={
            home.dailyPrep.total > 0
              ? (home.dailyPrep.completed / home.dailyPrep.total) * 100
              : 0
          }
        />
        <p className="text-xs tabular-nums text-text-muted">
          امتیاز آمادگی: {num(home.dailyPrep.prepPoints)} از {num(home.dailyPrep.prepPointsCap)}
        </p>
      </Card>

      <Button asChild size="lg">
        <Link href="/penguin">
          پنگوئنت رو آماده کن <ArrowRight />
        </Link>
      </Button>

      <MentorCard />

      <MissionsCard />

      {/* The city */}
      <div className="grid grid-cols-2 gap-3">
        {[
          { href: "/hideout", label: "مخفیگاه", hint: "بساز و جمع کن", icon: Warehouse },
          { href: "/city", label: "شهر", hint: "جنگ محله‌ها امشب", icon: MapIcon },
          { href: "/research", label: "ترفندها", hint: "ساختمون تازه باز کن", icon: Lightbulb },
          { href: "/trade", label: "بازار جنس", hint: "بخر و بفروش", icon: ArrowLeftRight },
          { href: "/crew", label: "نیروها", hint: "استخدام کن، کار بده", icon: HardHat },
          { href: "/raids", label: "دستبرد", hint: "جاسوسی کن، جنس بدزد", icon: Swords },
          { href: "/hideouts", label: "مخفیگاه‌ها", hint: "یه شعبه‌ی دیگه بزن", icon: Building2 },
          { href: "/leaderboard", label: "بهترین‌ها", hint: "قوی‌ترین پنگوئن‌ها", icon: Trophy },
          { href: "/profile", label: "پروفایل", hint: "درجه و مدال‌ها", icon: Users },
        ].map(({ href, label, hint, icon: Icon }) => (
          <Link key={href} href={href}>
            <Card className="flex h-full items-center gap-3 p-3 transition-colors duration-200 ease-out-expo hover:border-border-strong">
              <Icon className="size-4 shrink-0 text-text-muted" strokeWidth={1.5} />
              <div className="min-w-0">
                <p className="font-display text-sm font-semibold tracking-tight">{label}</p>
                <p className="truncate text-[11px] text-text-muted">{hint}</p>
              </div>
            </Card>
          </Link>
        ))}
      </div>

      {/* Market refresh */}
      <Link href="/market">
        <Card className="flex items-center gap-3 p-4 transition-colors duration-200 ease-out-expo hover:border-border-strong">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
            <Store className="size-4" strokeWidth={1.5} />
          </span>
          <div className="flex-1">
            <p className="font-display text-sm font-semibold tracking-tight">
              فروشگاه شبانه
            </p>
            <p className="text-xs text-text-muted">
              {marketLeft !== null
                ? `جنس تازه تا ${formatHms(marketLeft)} دیگه میاد`
                : "نصفه‌شب جنس تازه میاد"}
            </p>
          </div>
          <ArrowRight className="size-4 text-text-muted" />
        </Card>
      </Link>

      {/* Referral */}
      {me && (
        <Card className="flex items-center gap-3 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
            <Users className="size-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-mono text-sm font-semibold tracking-wider">
              {me.referral.code}
            </p>
            <p className="text-xs tabular-nums text-text-muted">
              {num(me.referral.referredCount)} نفر دعوت کردی • {num(me.referral.activatedCount)} نفر{" "}
              اومدن تو بازی • {num(me.referral.voucherEarned)} ژتون گرفتی
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={copyReferral}
            aria-label="کپی کد دعوت"
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "کپی شد" : "کپی"}
          </Button>
        </Card>
      )}
      {/* Dev: trigger fake fight */}
      {process.env.NODE_ENV !== "production" && (
        <Button
          variant="secondary"
          size="lg"
          onClick={handleDevRunFight}
          disabled={devRunning}
          className="mt-2 border-dashed border-amber-500/30 text-amber-400"
        >
          <Swords className="size-4" />
          {devRunning ? "دعوا داره اجرا می‌شه…" : "آزمایشی: یه دعوای الکی راه بنداز"}
        </Button>
      )}
    </main>
  );
}
