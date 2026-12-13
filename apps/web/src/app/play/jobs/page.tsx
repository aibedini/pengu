"use client";

import * as React from "react";
import { Briefcase, Check, Flame, Lock, Siren, Zap } from "lucide-react";
import { toast } from "sonner";

import { ApiError, doJob, getJobs, payBail } from "@/lib/api";
import type { CrimeChapter, JobsResponse } from "@/lib/types";
import { clockFa, goodsList, jobsText as t, num, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

function Meter({ value, max, tone }: { value: number; max: number; tone: "ice" | "combat" }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface-elevated" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <div className={cn("h-full rounded-full", tone === "ice" ? "bg-ice" : "bg-combat")} style={{ width: `${Math.min(100, (value / max) * 100)}%` }} />
    </div>
  );
}

export default function JobsPage() {
  const shell = useShell();
  const me = shell.me?.user.username ?? "";
  const [data, setData] = React.useState<JobsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [open, setOpen] = React.useState<number | null>(null);
  const load = React.useCallback(() => getJobs().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const run = async (key: string) => {
    setBusy(key);
    try {
      const r = await doJob(key);
      if (r.outcome === "SUCCESS") {
        toast.success(t.success(goodsList({ fish: r.fish, ...r.goods })));
        if (r.mastered) toast.success(t.masteredToast);
        if (r.chapterDone) toast.success(`${t.chapterToast(r.chapterDone)} ${t.chapters[r.chapterDone]?.outro ?? ""}`, { duration: 8000 });
      } else if (r.outcome === "BUSTED") toast.error(t.busted);
      else toast(t.fail);
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const bail = async (username: string) => {
    setBusy(`bail:${username}`);
    try {
      const r = await payBail(username);
      toast.success(t.bailed(r.fish));
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!data) return <div className="m-4 h-80 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  // The newest open chapter starts unfolded.
  const current = data.chapters.filter((c) => c.unlocked && !c.done).at(-1)?.n ?? data.chapters.filter((c) => c.unlocked).at(-1)?.n ?? 1;
  const shown = open ?? current;
  const jailed = timeLeft(data.jailUntil);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      <section className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
          <p className="flex items-center justify-between text-xs text-text-muted">
            <span className="flex items-center gap-1"><Zap className="size-4 text-ice" aria-hidden /> {t.energy}</span>
            <span className="font-bold text-text-primary">{num(data.energy)}/{num(data.maxEnergy)}</span>
          </p>
          <Meter value={data.energy} max={data.maxEnergy} tone="ice" />
          <p className="text-[11px] text-text-muted">{data.nextEnergyAt ? t.nextEnergy(clockFa(data.nextEnergyAt)) : t.energyFull}</p>
        </div>
        <div className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
          <p className="flex items-center justify-between text-xs text-text-muted">
            <span className="flex items-center gap-1"><Flame className="size-4 text-combat" aria-hidden /> {t.heat}</span>
            <span className="font-bold text-text-primary">{num(data.heat)}</span>
          </p>
          <Meter value={data.heat} max={100} tone="combat" />
          <p className="text-[11px] text-text-muted">{t.heatNote(data.bustPct)}</p>
        </div>
      </section>
      <p className="text-xs text-text-muted">{t.heatHelp}</p>

      {jailed && (
        <section className="flex flex-col gap-3 rounded-2xl border border-combat/50 bg-combat/10 p-4" role="status">
          <p className="flex items-center gap-2 font-bold text-combat"><Siren className="size-5" aria-hidden /> {t.jailTitle}</p>
          <p className="text-sm">{t.jailLeft(jailed)}</p>
          <Button variant="danger" className="min-h-11" disabled={busy !== null} onClick={() => bail(me)}>
            {t.bailMe(data.bail)}
          </Button>
        </section>
      )}

      {data.familyJailed.length > 0 && (
        <section aria-label={t.mates} className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">{t.mates}</h2>
          <ul className="flex flex-col gap-2">
            {data.familyJailed.map((m) => (
              <li key={m.username} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-sm">
                <span className="min-w-0">
                  <bdi className="font-semibold">{m.username}</bdi>
                  <span className="block text-xs text-text-muted">{timeLeft(m.jailUntil)}</span>
                </span>
                <Button size="sm" variant="secondary" className="min-h-11 shrink-0" disabled={busy !== null} onClick={() => bail(m.username)}>
                  {t.bailMate(m.bail)}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="text-xs text-text-muted">{t.chanceHelp}</p>
      <ol className="flex flex-col gap-3">
        {data.chapters.map((ch) => (
          <ChapterCard
            key={ch.n}
            ch={ch}
            open={shown === ch.n}
            onToggle={() => setOpen(shown === ch.n ? 0 : ch.n)}
            mastery={data.mastery}
            energy={data.energy}
            jailed={jailed !== null}
            busy={busy}
            run={run}
          />
        ))}
      </ol>
    </div>
  );
}

function ChapterCard({
  ch,
  open,
  onToggle,
  mastery,
  energy,
  jailed,
  busy,
  run,
}: {
  ch: CrimeChapter;
  open: boolean;
  onToggle: () => void;
  mastery: number;
  energy: number;
  jailed: boolean;
  busy: string | null;
  run: (key: string) => void;
}) {
  const story = t.chapters[ch.n];
  const masteredCount = ch.jobs.filter((j) => j.mastered).length;
  return (
    <li className={cn("rounded-2xl border bg-surface", ch.done ? "border-success/40" : ch.unlocked ? "border-gold/40" : "border-border opacity-70")}>
      <button type="button" onClick={onToggle} aria-expanded={open} disabled={!ch.unlocked} className="flex min-h-11 w-full items-center gap-3 p-3 text-start">
        <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", ch.done ? "bg-success/20 text-success" : ch.unlocked ? "bg-gold/20 text-gold" : "bg-surface-elevated text-text-muted")}>
          {ch.done ? <Check className="size-4" aria-hidden /> : ch.unlocked ? <Briefcase className="size-4" aria-hidden /> : <Lock className="size-4" aria-hidden />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-xs text-text-muted">{t.chapter(ch.n)}</span>
          <span className="block font-semibold">{story?.title}</span>
        </span>
        <span className="shrink-0 text-xs text-text-muted">
          {ch.done ? t.done : ch.unlocked ? `${num(masteredCount)}/${num(ch.jobs.length)}` : ch.n > 1 ? t.lockedPrev : t.lockedLevel(ch.minLevel)}
        </span>
      </button>
      {open && ch.unlocked && (
        <div className="flex flex-col gap-2 border-t border-border p-3">
          <p className="text-sm leading-relaxed text-text-muted">{ch.done ? story?.outro : story?.intro}</p>
          {!ch.done && <p className="text-xs text-gold">{t.chapterReward(ch.rewardFish)}</p>}
          <ul className="flex flex-col gap-2">
            {ch.jobs.map((j) => {
              const info = t.jobs[j.key];
              return (
                <li key={j.key} className="flex items-center gap-3 rounded-xl border border-border bg-background/40 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-1 text-sm font-semibold">
                      {info?.name ?? j.key}
                      {j.mastered && <span className="rounded bg-success/15 px-1.5 text-[10px] text-success">{t.mastered}</span>}
                    </p>
                    <p className="text-xs text-text-muted">{info?.about}</p>
                    <p className="text-xs">
                      {t.reward(j.fishMin, j.fishMax)}
                      {j.goods && Object.keys(j.goods).length > 0 && ` + ${goodsList(j.goods)}`} • {t.chance(j.chance)} • {t.progress(j.wins, mastery)}
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="gold"
                    className="min-h-11 shrink-0"
                    disabled={jailed || busy !== null || energy < j.energy}
                    onClick={() => run(j.key)}
                  >
                    <Zap aria-hidden /> {t.cost(j.energy)}
                  </Button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
}
