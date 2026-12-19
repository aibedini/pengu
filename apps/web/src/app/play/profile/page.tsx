"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Flame, Globe, ListChecks, LogOut, Medal, Shirt, Sparkles, Trophy, Vibrate, Volume2, Wallet, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { logout } from "@/lib/api";
import { dateFa, num, profileText as t, rankName } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useReduceMotion } from "@/components/play/motion-pref";
import { feedback, useHapticsPref, useSoundPref } from "@/lib/feedback";
import { useShell } from "@/components/play/shell-data";
import { VacationCard } from "@/components/play/vacation-card";

const RANKS = ["associate", "soldier", "capo", "consigliere", "underboss", "boss", "godfather"] as const;

const LINKS: { href: string; key: keyof typeof t.links; icon: LucideIcon }[] = [
  { href: "/play/achievements", key: "achievements", icon: Medal },
  { href: "/play/missions", key: "missions", icon: ListChecks },
  { href: "/play/leaderboard", key: "leaderboard", icon: Trophy },
  { href: "/play/penguin", key: "penguin", icon: Shirt },
  { href: "/play/wallet", key: "wallet", icon: Wallet },
];

/** Handoff 27: who you are in the family, and this device's settings. Level and rank come from the server. */
export default function PlayProfile() {
  const router = useRouter();
  const { me, progress, error, refresh, online } = useShell();
  const [reduce, setReduce] = useReduceMotion();
  const [sound, setSound] = useSoundPref();
  const [haptics, setHaptics] = useHapticsPref();
  const [leaving, setLeaving] = React.useState(false);

  async function signOut() {
    setLeaving(true);
    try {
      await logout();
      router.replace("/");
    } catch {
      toast.error(t.logoutFailed);
      setLeaving(false);
    }
  }

  if (!progress) {
    return error ? (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={refresh} />
      </div>
    ) : (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </div>
    );
  }

  const p = progress;
  const span = Math.max(1, p.nextLevelXp - p.levelXp);
  const into = Math.max(0, p.xp - p.levelXp);
  const pct = Math.min(100, (into / span) * 100);
  const medals = p.achievements.filter((a) => a.unlockedAt).length;
  const rankIdx = RANKS.indexOf(p.rank.key);

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <BackHeader href="/play/more" back={t.back} title={t.title} />

      {/* Who you are */}
      <section className="flex flex-col items-center gap-2 rounded-xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background p-4 text-center">
        <Art src={`characters/${p.rank.key}`} size={140} className="drop-shadow-xl" />
        <p className="text-xl font-bold">
          <bdi>{me?.user.username}</bdi>
        </p>
        <p className="flex items-center gap-2 text-sm">
          <Art src={`ranks/${p.rank.key}`} size={22} />
          <span className="font-semibold text-gold">{rankName[p.rank.key] ?? p.rank.title}</span>
          <span className="text-text-muted">• {t.level(p.level)}</span>
        </p>
        <div className="w-full max-w-sm">
          <div className="h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuemin={0} aria-valuemax={span} aria-valuenow={into}>
            <div className="h-full rounded-full bg-ice" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-xs tabular-nums text-text-muted">{t.xpTo(into, span, p.level + 1)}</p>
        </div>
        <p className="text-xs text-text-muted">
          {p.nextRank ? t.nextRank(rankName[p.nextRank.key] ?? p.nextRank.title, p.nextRank.minLevel) : t.topRank}
        </p>
        {me?.user.createdAt && <p className="text-[11px] text-text-muted">{t.joined(dateFa(me.user.createdAt))}</p>}
      </section>

      {/* Rank ladder */}
      <section aria-labelledby="ranks-h" className="flex flex-col gap-2">
        <h2 id="ranks-h" className="text-sm font-bold">
          {t.ranks}
        </h2>
        <ol className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {RANKS.map((r, i) => (
            <li
              key={r}
              aria-current={i === rankIdx ? "step" : undefined}
              className={cn(
                "flex w-20 shrink-0 flex-col items-center gap-1 rounded-xl border p-2 text-center",
                i === rankIdx ? "border-gold bg-gold/10" : i < rankIdx ? "border-border bg-surface" : "border-border bg-surface opacity-50"
              )}
            >
              <Art src={`ranks/${r}`} size={36} className={i > rankIdx ? "grayscale" : undefined} />
              <span className="text-[11px] font-semibold">{rankName[r]}</span>
            </li>
          ))}
        </ol>
      </section>

      {/* Quick numbers */}
      <section className="grid grid-cols-3 gap-2">
        {(
          [
            [Flame, p.streak.current, t.streak],
            [Sparkles, p.streak.best, t.best],
            [Medal, medals, t.medals],
          ] as const
        ).map(([Icon, n, label]) => (
          <div key={label} className="flex flex-col items-center gap-1 rounded-xl border border-border bg-surface p-3">
            <Icon className="size-5 text-gold" aria-hidden />
            <span className="text-xl font-bold tabular-nums">{num(n)}</span>
            <span className="text-[11px] text-text-muted">{label}</span>
          </div>
        ))}
      </section>

      <nav aria-label={t.title}>
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {LINKS.map(({ href, key, icon: Icon }) => (
            <li key={key}>
              <Link href={href} className="flex min-h-12 items-center gap-3 px-3 hover:bg-surface-elevated">
                <Icon className="size-5 text-ice" aria-hidden />
                <span className="flex-1 text-sm">{t.links[key]}</span>
                <ChevronLeft className="size-4 text-text-muted ltr:rotate-180" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* Settings */}
      <section aria-labelledby="set-h" className="flex flex-col gap-2">
        <h2 id="set-h" className="text-sm font-bold">
          {t.settings}
        </h2>
        {!online && <p className="text-xs text-gold">{t.offline}</p>}
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          <div className="flex min-h-14 items-center gap-3 px-3 py-2">
            <Globe className="size-5 text-ice" aria-hidden />
            <div className="flex-1">
              <p className="text-sm">{t.language}</p>
              <p className="text-[11px] text-text-muted">{t.languageNote}</p>
            </div>
            <span className="text-sm text-text-muted">{t.languageValue}</span>
          </div>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
            <Volume2 className="size-5 text-ice" aria-hidden />
            <span className="flex-1">
              <span className="block text-sm">{t.sound}</span>
              <span className="block text-[11px] text-text-muted">{t.soundNote}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={sound}
              onChange={(e) => {
                setSound(e.target.checked);
                if (e.target.checked) feedback("tap");
              }}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-7 w-12 shrink-0 rounded-full border border-border bg-background transition-colors peer-checked:bg-ice peer-focus-visible:ring-2 peer-focus-visible:ring-ice/60 after:absolute after:top-0.5 after:start-0.5 after:size-5.5 after:rounded-full after:bg-text-primary after:transition-all peer-checked:after:start-[1.4rem]"
            />
          </label>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
            <Vibrate className="size-5 text-ice" aria-hidden />
            <span className="flex-1">
              <span className="block text-sm">{t.haptics}</span>
              <span className="block text-[11px] text-text-muted">{t.hapticsNote}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={haptics}
              onChange={(e) => {
                setHaptics(e.target.checked);
                if (e.target.checked) feedback("tap");
              }}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-7 w-12 shrink-0 rounded-full border border-border bg-background transition-colors peer-checked:bg-ice peer-focus-visible:ring-2 peer-focus-visible:ring-ice/60 after:absolute after:top-0.5 after:start-0.5 after:size-5.5 after:rounded-full after:bg-text-primary after:transition-all peer-checked:after:start-[1.4rem]"
            />
          </label>
          <label className="flex min-h-14 cursor-pointer items-center gap-3 px-3 py-2">
            <Sparkles className="size-5 text-ice" aria-hidden />
            <span className="flex-1">
              <span className="block text-sm">{t.motion}</span>
              <span className="block text-[11px] text-text-muted">{t.motionNote}</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={reduce}
              onChange={(e) => {
                setReduce(e.target.checked);
                toast.success(t.saved);
              }}
              className="peer sr-only"
            />
            <span
              aria-hidden
              className="relative h-7 w-12 shrink-0 rounded-full border border-border bg-background transition-colors peer-checked:bg-ice peer-focus-visible:ring-2 peer-focus-visible:ring-ice/60 after:absolute after:top-0.5 after:start-0.5 after:size-5.5 after:rounded-full after:bg-text-primary after:transition-all peer-checked:after:start-[1.4rem]"
            />
          </label>
        </div>
        <VacationCard />
        <Button variant="outline" className="mt-2 h-11 text-combat" disabled={leaving} onClick={signOut}>
          <LogOut /> {leaving ? t.loggingOut : t.logout}
        </Button>
      </section>
    </div>
  );
}
