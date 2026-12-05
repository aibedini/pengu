"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Crown, Flag, Flame, Hourglass, Scale, Shield, Users, X } from "lucide-react";

import { toast } from "sonner";

import { ApiError, answerRevenge, getRivalries, getTurf, getTurfLive } from "@/lib/api";
import type { LiveDistrict, Rivalry, TurfLive, TurfResponse } from "@/lib/types";
import { districtName, num, signed, warText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const POLL_MS = 5000;
const DISTRICT_ART = new Set(["old_quarter", "pearl_row", "dockside", "iron_yard"]);
const artOf = (name: string) => {
  const slug = name.toLowerCase().replace(/\s+/g, "_");
  return DISTRICT_ART.has(slug) ? `districts/${slug}` : null;
};

function DistrictArt({ name, size }: { name: string; size: number }) {
  const a = artOf(name);
  return a ? <Art src={a} size={size} /> : <Flag className="text-ice" style={{ width: size * 0.6, height: size * 0.6 }} aria-hidden />;
}

/** Handoff 20: the district war, live while fights run, then the winner. Points come from the server. */
export default function PlayWar() {
  const shell = useShell();
  const [live, setLive] = React.useState<TurfLive | null>(null);
  const [turf, setTurf] = React.useState<TurfResponse | null>(null);
  const [rivals, setRivals] = React.useState<Rivalry[] | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [l, tr, r] = await Promise.all([getTurfLive(), getTurf(), getRivalries()]);
      setLive(l);
      setTurf(tr);
      setRivals(r.rivalries);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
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
      toast.error(err instanceof ApiError ? err.message : "یه مشکلی پیش اومد. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  if (failed && !live) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState onRetry={() => void load()} />
      </div>
    );
  }
  if (!live || !turf || !rivals) {
    return (
      <div className="flex flex-col gap-4 px-4 py-6">
        <LoadingState rows={5} />
      </div>
    );
  }

  const ranked: LiveDistrict[] = [...live.districts].filter((d) => d.fighters > 0).sort((a, b) => b.weightMilli - a.weightMilli);
  const top = ranked[0];
  const tied = live.settled && ranked.length > 1 && ranked[1].weightMilli === top.weightMilli;
  const maxW = Math.max(1, ...ranked.map((d) => d.weightMilli));
  const allFights = ranked.reduce((n, d) => n + d.fighters, 0);
  const doneFights = ranked.reduce((n, d) => n + d.fought, 0);
  const myDistrict = turf.me.districtId;
  const latest = turf.me.latest;
  const holder = live.weeklyHolder && live.districts.find((d) => d.districtId === live.weeklyHolder?.districtId);
  const testMoney = shell.home?.fakeMoneyMode !== false;
  const status = live.night === "" ? t.sub.none : live.settled ? t.sub.done : t.sub.live;

  return (
    <div className="flex flex-col gap-5 px-4 py-4">
      <BackHeader href="/play/battle" back={t.back} title={t.title} sub={status} />

      {/* Hero: winner, tie, live or nothing yet */}
      <section
        aria-live="polite"
        className="flex flex-col items-center gap-2 overflow-hidden rounded-xl border border-border bg-gradient-to-b from-surface-elevated via-surface to-background p-5 text-center"
      >
        {ranked.length === 0 ? (
          <>
            <Hourglass className="size-10 text-text-muted" aria-hidden />
            <p className="text-lg font-bold">{t.noneYet}</p>
            <p className="text-xs text-text-muted">{t.noneSub}</p>
          </>
        ) : !live.settled ? (
          <>
            <Hourglass className="size-10 text-ice motion-safe:animate-pulse" aria-hidden />
            <p className="text-lg font-bold">{t.liveNow}</p>
            <p className="text-xs text-text-muted">{t.liveSub(doneFights, allFights)}</p>
          </>
        ) : tied ? (
          <>
            <Scale className="size-10 text-gold" aria-hidden />
            <p className="text-xl font-black text-gold">{t.tied}</p>
            <p className="text-xs text-text-muted">{t.tiedSub}</p>
          </>
        ) : (
          <>
            <DistrictArt name={top.name} size={96} />
            <p className="rounded-full border border-gold/50 bg-gold/10 px-5 py-1.5 text-xl font-black text-gold">
              {t.took(districtName(top.name))}
            </p>
            {ranked.length === 1 && <p className="text-xs text-text-muted">{t.single}</p>}
          </>
        )}
      </section>

      {/* My share */}
      {latest && latest.outcome && (
        <section aria-label={t.yourResult} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
          <Art src="resources/coin" size={32} />
          <div className="flex-1">
            <p className="text-sm font-semibold">{t.outcome[latest.outcome]}</p>
            <p className="text-xs text-text-muted">{t.yourResult}</p>
          </div>
          <p className={cn("text-lg font-bold tabular-nums", latest.payout > 0 ? "text-success" : "text-text-muted")}>
            <bdi>{signed(latest.payout)}</bdi> <span className="text-xs font-normal">{t.coins}</span>
          </p>
          {testMoney && <span className="rounded bg-gold px-1.5 text-[10px] font-semibold text-on-gold">{t.testTag}</span>}
        </section>
      )}

      {holder && live.weeklyHolder && (
        <div className="flex items-center gap-3 rounded-xl border border-gold/30 bg-gold/5 p-3 text-sm">
          <Crown className="size-5 shrink-0 text-gold" aria-hidden />
          <span>{t.weekly(districtName(holder.name), live.weeklyHolder.nightsWon)}</span>
        </div>
      )}

      {/* Ranking */}
      {ranked.length > 0 && (
        <section aria-labelledby="table-h" className="flex flex-col gap-2">
          <h2 id="table-h" className="text-sm font-bold">
            {t.table}
          </h2>
          <ol className="flex flex-col gap-2">
            {ranked.map((d, i) => {
              const mine = d.districtId === myDistrict;
              const first = live.settled && !tied && i === 0;
              return (
                <li
                  key={d.districtId}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-3",
                    first ? "border-gold/50 bg-gold/5" : mine ? "border-ice/50 bg-ice/5" : "border-border bg-surface"
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span className={cn("w-6 text-center text-lg font-bold tabular-nums", first ? "text-gold" : "text-text-muted")}>{num(i + 1)}</span>
                    <DistrictArt name={d.name} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {districtName(d.name)}
                        {mine && <span className="ms-2 rounded-full border border-ice/40 px-2 text-[10px] text-ice">{t.mine}</span>}
                      </p>
                      <p className="text-[11px] text-text-muted">{t.record(d.wins, d.draws, d.losses)}</p>
                    </div>
                    <span className="text-sm font-bold tabular-nums">{t.points(Math.round(d.weightMilli / 1000))}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-background" aria-hidden>
                    <div className={cn("h-full rounded-full", first ? "bg-gold" : mine ? "bg-ice" : "bg-border-strong")} style={{ width: `${(d.weightMilli / maxW) * 100}%` }} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-text-muted">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" aria-hidden /> {t.fought(d.fought, d.fighters)}
                    </span>
                    {d.frontLine > 0 && (
                      <span className="flex items-center gap-1 text-combat">
                        <Shield className="size-3.5" aria-hidden /> {t.front(d.frontLine)}
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <p className="text-xs leading-relaxed text-text-muted">{t.rules}</p>
      {testMoney && <p className="text-xs text-gold">{t.practice}</p>}

      {/* Revenge requests */}
      <section aria-labelledby="riv-h" className="flex flex-col gap-2">
        <h2 id="riv-h" className="flex items-center gap-2 text-sm font-bold">
          <Flame className="size-4 text-combat" aria-hidden /> {t.rivals}
        </h2>
        {rivals.length === 0 ? (
          <p className="rounded-xl border border-border bg-surface p-4 text-sm text-text-muted">{t.rivalsEmpty}</p>
        ) : (
          rivals.map((r) => (
            <div key={r.id} className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3 text-sm">
              <div className="flex items-center gap-2">
                <span className="flex-1">{r.incoming ? t.rivalIn(r.challenger) : t.rivalOut(r.target)}</span>
                <span className="text-xs text-text-muted">{t.rivalStatus[r.status]}</span>
              </div>
              {r.incoming && r.status === "PENDING" && (
                <div className="flex gap-2">
                  <Button size="md" variant="combat" className="h-11" disabled={busy === r.id} onClick={() => answer(r.id, true)}>
                    <Check /> {t.accept}
                  </Button>
                  <Button size="md" variant="outline" className="h-11" disabled={busy === r.id} onClick={() => answer(r.id, false)}>
                    <X /> {t.decline}
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </section>

      <Button asChild variant="secondary" className="h-11">
        <Link href="/play/city">{t.city}</Link>
      </Button>
    </div>
  );
}
