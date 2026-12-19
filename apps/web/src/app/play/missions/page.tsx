"use client";

import * as React from "react";
import Link from "next/link";
import { Check, ChevronLeft, Flame, Gift, GraduationCap, Lock, RotateCcw } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimMentor, claimMission, claimStreak, getMentor, getMissions } from "@/lib/api";
import type { Mentor, MissionBoard, MissionState } from "@/lib/types";
import { mentorName, mentorStep, missionHref, missionText, num, tasksText as t, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { toPlay } from "@/components/play/classic-link-bridge";
import { useShell } from "@/components/play/shell-data";
import { feedback } from "@/lib/feedback";

const play = (href: string) => toPlay(href) ?? href;

function Bar({ value, max, tone = "ice" }: { value: number; max: number; tone?: "ice" | "gold" }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className={cn("h-full rounded-full", tone === "gold" ? "bg-gold" : "bg-ice")} style={{ width: `${pct}%` }} />
    </div>
  );
}

function Reward({ fish, xp }: { fish: number; xp: number }) {
  return (
    <span className="inline-flex items-center gap-2 text-xs tabular-nums text-text-muted">
      <span className="inline-flex items-center gap-1">
        <Art src="resources/fish" size={16} /> <bdi>{num(fish)}</bdi>
      </span>
      <span className="inline-flex items-center gap-1">
        <Art src="resources/xp" size={16} /> <bdi>{num(xp)}</bdi>
      </span>
    </span>
  );
}

function MissionItem({ m, busy, onClaim }: { m: MissionState; busy: boolean; onClaim: (key: string) => void }) {
  const href = missionHref[m.key];
  return (
    <li className={cn("flex flex-col gap-2 rounded-xl border p-3", m.ready ? "border-gold/50 bg-gold/5" : "border-border bg-surface")}>
      <div className="flex items-start gap-2">
        <span className={cn("flex-1 text-sm", m.claimed && "text-text-muted line-through")}>{missionText[m.key] ?? m.key}</span>
        <Reward fish={m.fish} xp={m.xp} />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <Bar value={m.progress} max={m.target} tone={m.ready ? "gold" : "ice"} />
        </div>
        <span className="w-12 text-end text-xs tabular-nums">
          <bdi>
            {num(Math.min(m.progress, m.target))}/{num(m.target)}
          </bdi>
        </span>
        {m.claimed ? (
          <span className="flex min-h-11 items-center gap-1 text-xs text-success">
            <Check className="size-4" aria-hidden /> {t.done}
          </span>
        ) : m.ready ? (
          <Button variant="gold" className="h-11" disabled={busy} onClick={() => onClaim(m.key)}>
            <Gift /> {t.claim}
          </Button>
        ) : href ? (
          <Button asChild variant="outline" className="h-11">
            <Link href={play(href)}>{t.go}</Link>
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** Handoff 21 + 22: daily streak, the mentor's ten steps, and daily/weekly missions. Rewards are fish and XP only. */
export default function PlayTasks() {
  const shell = useShell();
  const [board, setBoard] = React.useState<MissionBoard | null>(null);
  const [mentor, setMentor] = React.useState<Mentor | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    setFailed(false);
    getMissions().then(setBoard, () => setFailed(true));
    getMentor().then(setMentor, () => setMentor(null));
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(load);
    return () => cancelAnimationFrame(frame);
  }, [load]);

  async function run<T>(key: string, fn: () => Promise<T>, ok: (r: T) => string) {
    setBusy(key);
    try {
      const r = await fn();
      feedback("coin");
      toast.success(ok(r));
      shell.refresh();
      load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(null);
    }
  }

  if (failed) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={load} />
      </div>
    );
  }
  if (!board || !shell.progress) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </div>
    );
  }

  const streak = shell.progress.streak;
  const week = streak.week ?? [];
  const todayDay = streak.claimedToday ? streak.current : streak.nextDay;
  const cur = mentor && !mentor.finished ? mentor.current : null;
  const curText = cur ? mentorStep(cur) : null;
  const chest = board.chest;
  const dailyLeft = timeLeft(board.daily[0]?.resetsAt);
  const weeklyLeft = timeLeft(chest.resetsAt);

  return (
    <div className="flex flex-col gap-6 px-4 py-4">
      <BackHeader href="/play" back={t.back} title={t.title} sub={t.sub} />

      {/* 21: daily streak */}
      <section aria-labelledby="streak-h" className="flex flex-col gap-3 rounded-xl border border-border bg-gradient-to-b from-surface-elevated to-surface p-4">
        <div className="flex items-center gap-3">
          <Flame className="size-6 text-gold" aria-hidden />
          <div className="flex-1">
            <h2 id="streak-h" className="text-sm font-bold">
              {t.streak}
            </h2>
            <p className="text-xs text-text-muted">{t.streakSub(streak.current, streak.best)}</p>
          </div>
        </div>
        {streak.broken && (
          <p className="flex items-center gap-2 text-xs text-combat">
            <RotateCcw className="size-4" aria-hidden /> {t.broken}
          </p>
        )}
        {!streak.claimedToday && (streak.freezeNeeded ?? 0) > 0 && (
          <p className="text-xs text-ice" role="status">
            {t.freezeUsed(streak.freezeNeeded ?? 0)}
          </p>
        )}
        {streak.maxFreezes !== undefined && (
          <p className="text-[11px] text-text-muted">{t.freezes(streak.freezes ?? 0, streak.maxFreezes)}</p>
        )}
        {week.length > 0 && (
          <ol className="grid grid-cols-7 gap-1.5">
            {week.map((d) => {
              const past = d.day < todayDay || (d.day === todayDay && streak.claimedToday);
              const isToday = d.day === todayDay;
              const big = d.day % 7 === 0;
              return (
                <li
                  key={d.day}
                  aria-current={isToday ? "date" : undefined}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border px-0.5 py-2 text-center",
                    past ? "border-success/40 bg-success/10" : isToday ? "border-gold bg-gold/10" : "border-border bg-background/40",
                    big && !past && "border-gold/60"
                  )}
                >
                  <span className="text-[10px] text-text-muted">{isToday ? t.today : t.day(d.day)}</span>
                  {past ? <Check className="size-5 text-success" aria-label={t.done} /> : <Art src={big ? "loot/fish_bag" : "resources/fish"} size={22} />}
                  <span className="text-[10px] font-semibold tabular-nums">
                    <bdi>{num(d.fish)}</bdi>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        {streak.claimedToday ? (
          <p className="text-center text-xs text-success" role="status">
            {t.claimed}
          </p>
        ) : (
          <Button
            variant="gold"
            size="lg"
            className="h-12 whitespace-normal"
            disabled={busy === "streak"}
            onClick={() => run("streak", claimStreak, (r) => t.streakToast(r.rewardFish, r.rewardXp))}
          >
            {busy === "streak" ? t.claiming : t.claimToday(streak.nextFish, streak.nextXp)}
          </Button>
        )}
      </section>

      {/* 22: mentor */}
      {mentor && (
        <section aria-labelledby="mentor-h" className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="size-5 text-ice" aria-hidden />
            <h2 id="mentor-h" className="flex-1 text-sm font-bold">
              {t.mentor}
            </h2>
            {!mentor.finished && <span className="text-xs text-text-muted">{t.mentorStep(mentor.step + 1, mentor.steps.length)}</span>}
          </div>
          <Bar value={mentor.steps.filter((s) => s.claimed).length} max={mentor.steps.length} />
          {mentor.finished ? (
            <p className="rounded-xl border border-success/40 bg-success/10 p-3 text-sm">{t.mentorDone}</p>
          ) : (
            cur &&
            curText && (
              <div className="flex gap-3 rounded-xl border border-ice/40 bg-ice/5 p-3">
                <Art src="characters/godfather" size={64} alt={mentorName} />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="text-sm font-bold">{curText.title}</p>
                  <p className="text-xs italic text-text-muted">«{curText.line}»</p>
                  <p className="text-xs">{curText.goal}</p>
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
                    <Reward fish={cur.rewardFish} xp={cur.rewardXp} />
                    {mentor.ready ? (
                      <Button
                        variant="gold"
                        className="h-11"
                        disabled={busy === "mentor"}
                        onClick={() => run("mentor", claimMentor, (r) => t.mentorToast(r.rewardFish, r.rewardXp))}
                      >
                        <Gift /> {t.mentorClaim}
                      </Button>
                    ) : (
                      <Button asChild variant="secondary" className="h-11">
                        <Link href={play(cur.href)}>
                          {t.mentorGo} <ChevronLeft className="ltr:rotate-180" />
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            )
          )}
          {!mentor.finished && (
            <ol className="flex flex-col gap-1">
              {mentor.steps.map((s, i) => {
                const txt = mentorStep(s);
                const isCur = i === mentor.step;
                return (
                  <li
                    key={s.key}
                    className={cn("flex min-h-9 items-center gap-2 rounded-lg px-2 text-xs", isCur ? "bg-surface-elevated font-semibold" : "text-text-muted")}
                  >
                    <span className="w-5 text-center tabular-nums">{num(i + 1)}</span>
                    {s.claimed ? (
                      <Check className="size-4 text-success" aria-label={t.done} />
                    ) : isCur ? (
                      <span className="size-4 rounded-full border-2 border-ice" aria-hidden />
                    ) : (
                      <Lock className="size-3.5" aria-label={t.later} />
                    )}
                    <span className="flex-1 truncate">{txt.title}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      )}

      {/* missions */}
      <section aria-labelledby="daily-h" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="daily-h" className="text-sm font-bold">
            {t.daily}
          </h2>
          {dailyLeft && <span className="text-xs text-text-muted">{t.resets(dailyLeft)}</span>}
        </div>
        <ul className="flex flex-col gap-2">
          {board.daily.map((m) => (
            <MissionItem key={m.key} m={m} busy={busy === m.key} onClaim={(k) => run(k, () => claimMission(k), (r) => t.missionToast(r.fish, r.xp))} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="weekly-h" className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="weekly-h" className="text-sm font-bold">
            {t.weekly}
          </h2>
          {weeklyLeft && <span className="text-xs text-text-muted">{t.resets(weeklyLeft)}</span>}
        </div>
        <div className={cn("flex flex-col gap-2 rounded-xl border p-3", chest.ready ? "border-gold/60 bg-gold/10" : "border-gold/25 bg-surface")}>
          <div className="flex items-center gap-3">
            <Art src="loot/fish_bag" size={44} />
            <div className="flex-1">
              <p className="text-sm font-semibold">{t.chest}</p>
              <p className="text-xs text-text-muted">{missionText.weekly_chest}</p>
            </div>
            <Reward fish={chest.fish} xp={chest.xp} />
          </div>
          <Bar value={chest.progress} max={chest.target} tone="gold" />
          {chest.claimed ? (
            <p className="text-xs text-success">{t.chestDone}</p>
          ) : chest.ready ? (
            <Button
              variant="gold"
              className="h-11"
              disabled={busy === chest.key}
              onClick={() => run(chest.key, () => claimMission(chest.key), (r) => t.missionToast(r.fish, r.xp))}
            >
              <Gift /> {t.chestOpen}
            </Button>
          ) : (
            <p className="text-xs tabular-nums text-text-muted">
              <bdi>
                {num(chest.progress)}/{num(chest.target)}
              </bdi>
            </p>
          )}
        </div>
        <ul className="flex flex-col gap-2">
          {board.weekly.map((m) => (
            <MissionItem key={m.key} m={m} busy={busy === m.key} onClaim={(k) => run(k, () => claimMission(k), (r) => t.missionToast(r.fish, r.xp))} />
          ))}
        </ul>
      </section>
    </div>
  );
}
