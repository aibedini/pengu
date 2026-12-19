"use client";

import * as React from "react";
import { Calculator, Car, Crosshair, Eye, Fish, Scale, Shield, ShieldCheck, Smile, Swords, Truck, UserPlus, Users, type LucideIcon } from "lucide-react";
import { toast } from "sonner";

import { ApiError, assignCrew, dismissCrew, hireCrew } from "@/lib/api";
import type { CrewJob, Hideout } from "@/lib/types";
import { buildingName, crewText as t, goodName, jobAbout, jobName, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { goodArt } from "@/components/play/hud";
import { useShell } from "@/components/play/shell-data";
import { Stepper } from "@/components/play/stepper";
import { useHideout } from "@/components/play/use-hideout";

const JOBS: { key: CrewJob; icon: LucideIcon }[] = [
  { key: "fishers", icon: Fish },
  { key: "runners", icon: Truck },
  { key: "accountants", icon: Calculator },
  { key: "muscle", icon: Shield },
  { key: "lookouts", icon: Eye },
  { key: "shooters", icon: Crosshair },
  { key: "bodyguards", icon: ShieldCheck },
  { key: "drivers", icon: Car },
  { key: "lawyers", icon: Scale },
];

/** Handoff page 11: crew housing, morale, hiring and jobs, with the output they make. */
export default function CrewPage() {
  const { hideout, error, refetch } = useHideout();
  if (error && !hideout) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={refetch} />
      </div>
    );
  }
  if (!hideout) return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;
  // Re-mount the editor whenever the server's assignment changes.
  return <CrewEditor key={JSON.stringify(hideout.crew)} hideout={hideout} onChanged={refetch} />;
}

function CrewEditor({ hideout, onChanged }: { hideout: Hideout; onChanged: () => Promise<void> }) {
  const shell = useShell();
  const crew = hideout.crew;
  const [draft, setDraft] = React.useState<Record<CrewJob, number>>(() => {
    const d = { ...crew.jobs };
    for (const j of JOBS) d[j.key] = d[j.key] ?? 0;
    return d;
  });
  const [hireN, setHireN] = React.useState(Math.min(5, Math.max(0, crew.cap - crew.total)));
  const [pending, setPending] = React.useState(false);

  const assigned = Object.values(draft).reduce((a, b) => a + b, 0);
  const idle = crew.total - assigned;
  const changed = JOBS.some((j) => draft[j.key] !== (crew.jobs[j.key] ?? 0));
  const unit = (job: CrewJob) => crew.units?.find((u) => u.job === job);
  const room = Math.max(0, crew.cap - crew.total);
  const fish = hideout.goods.find((g) => g.key === "fish")?.amount ?? 0;
  const racket = hideout.district.racket;
  const lowMorale = crew.morale < 80;

  async function run(action: () => Promise<Hideout>, ok: string) {
    if (pending) return;
    setPending(true);
    try {
      await action();
      toast.success(ok);
      shell.refresh();
      await onChanged();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(false);
    }
  }

  const yieldOf = (job: CrewJob): { n: number; art: string; what: string } | null => {
    const base = crew.baseYield?.[job];
    if (!base) return null;
    const art = job === "fishers" ? goodArt.fish : job === "runners" ? goodArt[racket] : "resources/know_how";
    const what = job === "fishers" ? goodName.fish : job === "runners" ? goodName[racket] : "فوت‌وفن";
    return { n: base, art, what };
  };

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-start gap-3">
        <Users className="mt-1 size-7 shrink-0 text-ice" aria-hidden />
        <div>
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="text-xs text-text-muted">{t.sub}</p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">{t.housing(num(crew.total), num(crew.cap))}</p>
          <div className="h-2 overflow-hidden rounded-full bg-background" aria-hidden>
            <div className="h-full rounded-full bg-ice" style={{ inlineSize: `${crew.cap ? (crew.total / crew.cap) * 100 : 0}%` }} />
          </div>
          <p className="text-sm font-semibold">{t.idle(num(idle))}</p>
        </div>
        <div className={cn("flex flex-col gap-1 rounded-2xl border bg-surface p-3", lowMorale ? "border-danger/50" : "border-border")}>
          <p className="flex items-center gap-1 text-xs text-text-muted">
            <Smile className="size-3.5" aria-hidden /> {t.morale}
          </p>
          <p className={cn("text-2xl font-bold tabular-nums", lowMorale ? "text-danger" : "text-success")}>
            <bdi>{num(crew.morale)}٪</bdi>
          </p>
        </div>
      </section>
      <p className={cn("text-xs", lowMorale ? "text-danger" : "text-text-muted")}>{lowMorale ? t.moraleLow : t.moraleHint}</p>

      {/* Hire */}
      <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4" aria-labelledby="hire">
        <h2 id="hire" className="flex items-center gap-2 text-sm font-semibold">
          <UserPlus className="size-4 text-gold" aria-hidden /> {t.hire}
        </h2>
        {room === 0 ? (
          <p className="text-xs text-danger">{t.full}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Stepper id="hire-n" label={t.hireHow} value={hireN} min={0} max={room} onChange={setHireN} />
              <Button
                variant="gold"
                className="min-h-11"
                disabled={pending || hireN < 1 || hireN * crew.hireFish > fish}
                onClick={() => run(() => hireCrew(hireN), t.hired(num(hireN)))}
              >
                {hireN * crew.hireFish > fish ? t.noFish : t.hireBtn}
              </Button>
            </div>
            <p className="flex items-center gap-1 text-xs text-text-muted">
              <Art src="resources/fish" size={14} />
              {t.hireCost(num(crew.hireFish), num(hireN * crew.hireFish))}
            </p>
          </>
        )}
        {crew.idle > 0 && (
          <Button variant="ghost" className="min-h-11" disabled={pending} onClick={() => run(() => dismissCrew(crew.idle), t.dismissed)}>
            {t.dismiss(num(crew.idle))}
          </Button>
        )}
      </section>

      {/* Fighting strength */}
      <section className="grid grid-cols-3 gap-2 text-center" aria-label={t.strength}>
        {[
          { icon: Swords, label: t.attack, v: crew.attackPower },
          { icon: Shield, label: t.defense, v: crew.defensePower },
          { icon: Truck, label: t.carry, v: crew.carry },
        ].map(({ icon: I, label, v }) => (
          <div key={label} className="rounded-xl border border-border bg-surface p-2">
            <I className="mx-auto size-4 text-gold" aria-hidden />
            <p className="text-[11px] text-text-muted">{label}</p>
            <p className="font-bold tabular-nums"><bdi>{num(v ?? 0)}</bdi></p>
          </div>
        ))}
      </section>
      <p className="text-xs text-text-muted">{t.strengthNote}</p>

      {/* Jobs */}
      <section className="flex flex-col gap-2" aria-labelledby="jobs">
        <h2 id="jobs" className="text-sm font-semibold">
          {t.jobs}
        </h2>
        {crew.total === 0 && <p className="text-xs text-text-muted">{t.noCrew}</p>}
        {JOBS.map(({ key, icon: Icon }) => {
          const y = yieldOf(key);
          const n = draft[key] ?? 0;
          const u = unit(key);
          const cap = crew.unitCaps?.[key];
          const locked = cap !== undefined && cap === 0 && (crew.jobs[key] ?? 0) === 0;
          const makes = y ? Math.floor((n * y.n * crew.morale) / 100) : 0;
          return (
            <div
              key={key}
              className={cn(
                "flex flex-wrap items-center gap-3 rounded-xl border bg-surface p-3",
                n > 0 ? "border-ice/40" : "border-border"
              )}
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-background/60 text-ice">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{jobName[key]}</p>
                <p className="text-xs text-text-muted">
                  {y ? t.each(num(y.n), y.what) : (jobAbout[key] ?? (key === "muscle" ? t.muscle : t.lookouts))}
                </p>
                {u && (u.attack > 0 || u.defense > 0) && (
                  <p className="text-[11px] text-text-muted">{t.unitStats(num(u.attack), num(u.defense), num(u.carry))}</p>
                )}
                {cap !== undefined && u?.building && (
                  <p className={cn("text-[11px]", locked ? "text-danger" : "text-text-muted")}>
                    {locked ? t.needsBuilding(buildingName[u.building]) : t.capOf(num(cap), buildingName[u.building])}
                  </p>
                )}
                {y && n > 0 && (
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-success">
                    <Art src={y.art} size={14} /> {t.nowMakes}: <bdi className="tabular-nums">{num(makes)}</bdi>
                  </p>
                )}
              </div>
              <Stepper
                id={`job-${key}`}
                label={jobName[key]}
                value={n}
                min={0}
                max={Math.min(cap ?? Infinity, n + Math.max(0, idle))}
                onChange={(v) => setDraft({ ...draft, [key]: v })}
              />
            </div>
          );
        })}
        {idle < 0 && <p className="text-xs text-danger">{t.overAssigned}</p>}
        <div
          className={cn(
            "flex items-center justify-between gap-2 rounded-xl border border-border bg-surface/95 p-2 backdrop-blur",
            changed && "sticky bottom-24 border-gold/50 lg:bottom-4"
          )}
        >
          <span className={cn("ps-2 text-xs", changed ? "text-gold" : "text-text-muted")}>{changed ? t.unsaved : ""}</span>
          <div className="flex gap-2">
            <Button variant="ghost" className="min-h-11" disabled={!changed || pending} onClick={() => setDraft({ ...draft, ...crew.jobs })}>
              {t.reset}
            </Button>
            <Button
              variant="gold"
              className="min-h-11"
              disabled={!changed || pending || idle < 0}
              onClick={() => run(() => assignCrew(draft), t.saved)}
            >
              {pending ? "…" : t.save}
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
