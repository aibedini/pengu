"use client";

import * as React from "react";
import { Suspense } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Eye, Footprints, ShieldCheck, Swords, UserX } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getRaidBoard, raidHideout, scoutHideout } from "@/lib/api";
import type {
  BuildingKey,
  GoodKey,
  RaidBoard,
  RaidTarget,
  ScoutResult,
  SpyMissionKey,
} from "@/lib/types";
import {
  ago,
  buildingName,
  districtName,
  goodName,
  hideoutName,
  jobName,
  num,
  opsText as t,
  short,
  techName,
  timeLeft,
} from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { goodArt } from "@/components/play/hud";
import { useNow } from "@/components/play/safehouse-lib";
import { useShell } from "@/components/play/shell-data";

const STALE_MS = 12 * 3_600_000;

function lootLine(goods: Record<string, number>) {
  const parts = Object.entries(goods)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${short(v)} ${goodName[k as GoodKey] ?? k}`);
  return parts.length ? parts.join("، ") : t.nothing;
}

function Goods({ goods }: { goods: Record<string, number> }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {Object.entries(goods).map(([k, v]) => (
        <li
          key={k}
          className="flex items-center gap-1 rounded-lg border border-border bg-background/50 px-2 py-1 text-xs"
        >
          {goodArt[k as GoodKey] && (
            <Art src={goodArt[k as GoodKey]} size={14} />
          )}
          <bdi className="tabular-nums">{short(v)}</bdi>
          <span className="sr-only">{goodName[k as GoodKey] ?? k}</span>
        </li>
      ))}
    </ul>
  );
}

function OpsInner() {
  const shell = useShell();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const tab = params.get("tab") === "intel" ? "intel" : "raid";
  const [board, setBoard] = React.useState<RaidBoard | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<string | null>(null);
  const [mission, setMission] = React.useState<SpyMissionKey>("scout");
  const now = useNow(60_000);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      setBoard(await getRaidBoard());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.failed);
    }
  }, []);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  async function act(target: RaidTarget, kind: "raid" | "scout") {
    if (pending) return;
    setPending(`${kind}:${target.hideoutId}`);
    try {
      if (kind === "raid") {
        const r = await raidHideout(target.hideoutId);
        const note = t.raidNote(lootLine(r.loot), num(r.muscleLost));
        if (r.won)
          toast.success(t.raidWon(hideoutName(target.name)), {
            description: note,
          });
        else
          toast.error(t.raidLost(hideoutName(target.name)), {
            description: note,
          });
      } else {
        const r = await scoutHideout(target.hideoutId, mission);
        if (r.success && r.mission === "sabotage")
          toast.success(t.sabotageOk(hideoutName(target.name)));
        else if (r.success) toast.success(t.scoutOk(hideoutName(target.name)));
        else toast.error(t.scoutCaught(hideoutName(target.name)));
      }
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(null);
    }
  }

  const setTab = (v: string) =>
    router.replace(`${pathname}?tab=${v}`, { scroll: false });

  if (error && !board) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  }
  if (!board)
    return (
      <div
        className="m-4 h-96 animate-pulse rounded-2xl bg-surface"
        aria-busy="true"
      />
    );

  const cooldown = timeLeft(board.nextRaidAt);
  const shield = timeLeft(board.shieldUntil);
  const tooSmall = board.headquarters < board.minHeadquarters;
  const lastReport = (id: string): ScoutResult | undefined =>
    board.scoutReports.find((s) => s.hideoutId === id);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <header className="flex items-start gap-3">
        <Footprints className="mt-1 size-7 shrink-0 text-combat" aria-hidden />
        <div>
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="text-xs text-text-muted">{t.sub}</p>
        </div>
      </header>

      <div
        role="tablist"
        className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1"
      >
        {(["raid", "intel"] as const).map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cn(
              "min-h-11 rounded-lg text-sm font-semibold",
              tab === k ? "bg-gold text-on-gold" : "text-text-muted",
            )}
          >
            {t.tabs[k]}
          </button>
        ))}
      </div>

      <section className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">{t.attack}</p>
          <p className="text-xl font-bold tabular-nums">
            {num(board.attackPower)}
          </p>
          <p className="text-[11px] text-text-muted">
            {t.muscle(num(board.muscle))}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface p-3">
          <p className="text-xs text-text-muted">{t.defense}</p>
          <p className="text-xl font-bold tabular-nums">
            {num(board.defensePower)}
          </p>
          <p className="text-[11px] text-text-muted">
            {t.lookouts(num(board.lookouts))}
          </p>
        </div>
      </section>
      <div className="flex flex-col gap-1 text-xs text-text-muted">
        <p>{t.protectedEach(short(board.protected))}</p>
        {cooldown && <p className="text-combat">{t.nextRaid(cooldown)}</p>}
        {shield && (
          <p className="flex items-center gap-1 text-success">
            <ShieldCheck className="size-3.5" aria-hidden />{" "}
            {t.shielded(shield)}
          </p>
        )}
      </div>

      {tooSmall ? (
        <div className="rounded-2xl border border-dashed border-border p-6 text-center">
          <p className="text-sm font-semibold">
            {t.tooSmall(num(board.minHeadquarters))}
          </p>
          <p className="mt-1 text-xs text-text-muted">{t.tooSmallNote}</p>
        </div>
      ) : tab === "raid" ? (
        <>
          {board.muscle === 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs">
              {t.noMuscle}
              <Button asChild variant="secondary" className="min-h-11 shrink-0">
                <Link href="/play/crew">{t.toCrew}</Link>
              </Button>
            </div>
          )}
          {board.targets.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-text-muted">
              {t.noTargets}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {board.targets.map((tg) => {
                const rep = lastReport(tg.hideoutId);
                return (
                  <li
                    key={tg.hideoutId}
                    className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3"
                  >
                    <div className="flex items-center gap-3">
                      <Art src="buildings/headquarters" size={44} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">
                          {hideoutName(tg.name)}
                        </p>
                        <p className="truncate text-xs text-text-muted">
                          {t.targetLine(
                            tg.owner,
                            districtName(tg.districtName),
                            num(tg.headquarters),
                          )}
                        </p>
                      </div>
                    </div>
                    {rep?.report && (
                      <p className="text-xs text-text-muted">
                        {t.defensePower}: {num(rep.report.defensePower)} ·{" "}
                        {ago(rep.createdAt)}
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="secondary"
                        className="min-h-11"
                        disabled={pending !== null || board.lookouts === 0}
                        onClick={() => act(tg, "scout")}
                      >
                        <Eye aria-hidden /> {t.scout}
                      </Button>
                      <Button
                        variant="gold"
                        className="min-h-11"
                        disabled={
                          pending !== null ||
                          !board.canRaid ||
                          board.muscle === 0
                        }
                        aria-busy={pending === `raid:${tg.hideoutId}`}
                        onClick={() => act(tg, "raid")}
                      >
                        <Swords aria-hidden />{" "}
                        {pending === `raid:${tg.hideoutId}` ? "…" : t.raid}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">{t.history}</h2>
            {board.raids.length === 0 ? (
              <p className="text-xs text-text-muted">{t.noHistory}</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {board.raids.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center gap-3 rounded-lg bg-surface px-3 py-2 text-xs"
                  >
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 font-bold",
                        r.won
                          ? "bg-success/15 text-success"
                          : "bg-danger/15 text-danger",
                      )}
                    >
                      {r.won ? t.won : t.lost}
                    </span>
                    <span className="min-w-0 flex-1 truncate">
                      {r.role === "attacker"
                        ? t.youRaided(r.opponent)
                        : t.raidedYou(r.opponent)}{" "}
                      · {lootLine(r.loot)}
                    </span>
                    <span className="shrink-0 text-text-muted">
                      {ago(r.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : (
        <section className="flex flex-col gap-3">
          <p className="text-xs text-text-muted">{t.intelIntro}</p>
          {board.lookouts === 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-gold/40 bg-gold/10 p-3 text-xs">
              {t.lookouts(num(0))}
              <Button asChild variant="secondary" className="min-h-11 shrink-0">
                <Link href="/play/crew">{t.toCrew}</Link>
              </Button>
            </div>
          )}
          {board.scoutReports.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-text-muted">
              {t.noReport}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {board.scoutReports.map((s) => {
                const rep = s.report;
                const stale = now - Date.parse(s.createdAt) > STALE_MS;
                return (
                  <li
                    key={s.id}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border bg-surface p-3",
                      s.success ? "border-ice/40" : "border-danger/40",
                    )}
                  >
                    <p className="flex items-center justify-between gap-2 text-sm font-semibold">
                      <span className="flex items-center gap-2">
                        {rep ? t.reportOf(hideoutName(rep.name)) : t.caught}
                        <span className="rounded-full border border-border px-2 text-[10px] font-normal text-text-muted">
                          {t.missions[s.mission ?? "scout"]}
                        </span>
                      </span>
                      <time
                        dateTime={s.createdAt}
                        className="text-xs font-normal text-text-muted"
                      >
                        {ago(s.createdAt)}
                      </time>
                    </p>
                    {rep && (
                      <>
                        <p className="text-xs text-text-muted">
                          {rep.owner} · {districtName(rep.districtName)}
                        </p>
                        <dl className="grid grid-cols-3 gap-2 text-center text-xs">
                          <div className="rounded-lg bg-background/50 p-2">
                            <dt className="text-text-muted">
                              {t.defensePower}
                            </dt>
                            <dd className="font-bold tabular-nums">
                              {num(rep.defensePower)}
                            </dd>
                          </div>
                          <div className="rounded-lg bg-background/50 p-2">
                            <dt className="text-text-muted">
                              {jobName.muscle}
                            </dt>
                            <dd className="font-bold tabular-nums">
                              {num(rep.muscle)}
                            </dd>
                          </div>
                          <div className="rounded-lg bg-background/50 p-2">
                            <dt className="text-text-muted">
                              {jobName.lookouts}
                            </dt>
                            <dd className="font-bold tabular-nums">
                              {num(rep.lookouts)}
                            </dd>
                          </div>
                        </dl>
                        <p className="text-xs text-text-muted">{t.inStore}</p>
                        <Goods goods={rep.goods} />
                        <p className="text-[11px] text-text-muted">
                          {t.protectedEach(short(rep.protected))}
                        </p>
                        {rep.shieldUntil && timeLeft(rep.shieldUntil) && (
                          <p className="text-[11px] text-success">
                            {t.shieldUntil(timeLeft(rep.shieldUntil)!)}
                          </p>
                        )}
                        {rep.units &&
                          Object.values(rep.units).some((n) => n > 0) && (
                            <p className="text-[11px] text-text-muted">
                              {t.units}:{" "}
                              {Object.entries(rep.units)
                                .filter(([, n]) => n > 0)
                                .map(
                                  ([k, n]) =>
                                    `${num(n)} ${jobName[k as keyof typeof jobName] ?? k}`,
                                )
                                .join("، ")}
                            </p>
                          )}
                        {rep.buildings && (
                          <div className="flex flex-col gap-1">
                            <p className="text-xs text-text-muted">
                              {t.buildings}
                            </p>
                            <ul className="flex flex-wrap gap-1.5">
                              {Object.entries(rep.buildings).map(([k, lvl]) => (
                                <li
                                  key={k}
                                  className="rounded-lg border border-border bg-background/50 px-2 py-1 text-[11px]"
                                >
                                  {buildingName[k as BuildingKey] ?? k}{" "}
                                  <bdi className="tabular-nums">{num(lvl)}</bdi>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {rep.research && (
                          <p className="text-[11px] text-text-muted">
                            {t.research}:{" "}
                            {rep.research.length
                              ? rep.research.map((k) => techName(k)).join("، ")
                              : t.noResearch}
                          </p>
                        )}
                        {rep.sabotagedUntil && timeLeft(rep.sabotagedUntil) && (
                          <p className="text-[11px] text-combat">
                            {t.sabotagedUntil(timeLeft(rep.sabotagedUntil)!)}
                          </p>
                        )}
                        {stale && (
                          <p className="text-[11px] text-gold">{t.stale}</p>
                        )}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {board.targets.length > 0 && (board.missions?.length ?? 0) > 0 && (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-semibold">
                {t.missionPick}
              </legend>
              <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
                {board.missions.map((m) => {
                  const locked = board.radioRoom < m.radioRoom;
                  return (
                    <button
                      key={m.key}
                      type="button"
                      aria-pressed={mission === m.key}
                      disabled={locked}
                      onClick={() => setMission(m.key)}
                      className={cn(
                        "flex min-h-11 flex-col items-center justify-center rounded-lg px-1 text-xs font-semibold disabled:opacity-50",
                        mission === m.key
                          ? "bg-gold text-on-gold"
                          : "text-text-muted",
                      )}
                    >
                      {t.missions[m.key]}
                      {locked && (
                        <span className="text-[10px] font-normal">
                          {t.needsRadio}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {(() => {
                const m = board.missions.find((x) => x.key === mission);
                return (
                  m && (
                    <p className="text-[11px] text-text-muted">
                      {t.missionAbout[m.key]}{" "}
                      {t.missionNeeds(num(m.fish), num(m.lookouts))}
                    </p>
                  )
                );
              })()}
            </fieldset>
          )}
          {board.targets.length > 0 && (
            <ul className="flex flex-col gap-2">
              {board.targets.map((tg) => (
                <li
                  key={tg.hideoutId}
                  className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3"
                >
                  <UserX
                    className="size-5 shrink-0 text-text-muted"
                    aria-hidden
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">
                      {hideoutName(tg.name)}
                    </p>
                    <p className="truncate text-xs text-text-muted">
                      {tg.owner}
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    className="min-h-11 shrink-0"
                    disabled={
                      pending !== null ||
                      board.lookouts <
                        (board.missions?.find((m) => m.key === mission)
                          ?.lookouts ?? 1)
                    }
                    aria-busy={pending === `scout:${tg.hideoutId}`}
                    onClick={() => act(tg, "scout")}
                  >
                    <Eye aria-hidden />{" "}
                    {pending === `scout:${tg.hideoutId}`
                      ? "…"
                      : mission === "scout"
                        ? t.scout
                        : t.missions[mission]}
                    <span className="text-[11px] opacity-80">
                      ·{" "}
                      {t.scoutCost(
                        num(
                          board.missions?.find((m) => m.key === mission)
                            ?.fish ?? board.scoutFish,
                        ),
                      )}
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

/** Handoff pages 14-15: scouting reports and raids. Goods only, never coins; no invented odds. */
export default function OpsPage() {
  return (
    <Suspense
      fallback={
        <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" />
      }
    >
      <OpsInner />
    </Suspense>
  );
}
