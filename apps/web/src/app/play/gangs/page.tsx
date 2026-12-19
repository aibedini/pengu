"use client";

import * as React from "react";
import Link from "next/link";
import { Shield, Swords, Trophy } from "lucide-react";
import { toast } from "sonner";

import { ApiError, attackGang, getGangs } from "@/lib/api";
import type { GangsResponse } from "@/lib/types";
import { gangsText as t, goodsList, num, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";
import { useNow } from "@/components/play/safehouse-lib";
import { feedback } from "@/lib/feedback";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

/** Street gangs: a ladder of 30 computer enemies, fought with the crew. */
export default function GangsPage() {
  const shell = useShell();
  const now = useNow();
  const [data, setData] = React.useState<GangsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getGangs().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const attack = async () => {
    setBusy(true);
    try {
      const r = await attackGang();
      feedback(r.result.won ? "success" : "fail");
      if (r.result.won) toast.success(t.won(goodsList(r.result.loot as Record<string, number>)), { duration: 6000 });
      else toast(t.lost);
      if (r.result.crewLost > 0) toast(t.lostCrew(r.result.crewLost));
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
      await load();
    } finally {
      setBusy(false);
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

  const resting = data.nextAt && Date.parse(data.nextAt) > now ? timeLeft(data.nextAt) : null;
  const pct = ((data.level - 1) / data.maxLevel) * 100;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
        <div className="flex items-center justify-between text-xs text-text-muted">
          <span>{t.of(Math.min(data.level - 1, data.maxLevel), data.maxLevel)}</span>
          <span>{t.record(data.wins, data.fights)}</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-valuenow={data.level - 1} aria-valuemin={0} aria-valuemax={data.maxLevel}>
          <div className="h-full rounded-full bg-gold" style={{ inlineSize: `${pct}%` }} />
        </div>
      </section>

      {data.cleared ? (
        <section className="flex flex-col items-center gap-2 rounded-2xl border border-gold/50 bg-gold/10 p-6 text-center">
          <Trophy className="size-10 text-gold" aria-hidden />
          <p className="font-bold">{t.cleared}</p>
        </section>
      ) : (
        <section className="flex flex-col gap-3 rounded-2xl border border-combat/40 bg-surface p-4">
          <div>
            <p className="text-xs text-text-muted">{t.gang(data.level)}</p>
            <h2 className="text-lg font-bold">{t.names[(data.level - 1) % t.names.length]}</h2>
          </div>
          <div className="grid grid-cols-2 gap-2 text-center">
            <div className="rounded-xl border border-border bg-background/40 p-2">
              <Swords className="mx-auto size-4 text-gold" aria-hidden />
              <p className="text-[11px] text-text-muted">{t.yourAttack}</p>
              <p className="font-bold tabular-nums"><bdi>{num(data.attackPower)}</bdi></p>
            </div>
            <div className="rounded-xl border border-border bg-background/40 p-2">
              <Shield className="mx-auto size-4 text-combat" aria-hidden />
              <p className="text-[11px] text-text-muted">{t.theirDefense}</p>
              <p className="font-bold tabular-nums"><bdi>{num(data.defensePower ?? 0)}</bdi></p>
            </div>
          </div>
          {data.chance !== undefined && (
            <p className={cn("text-sm font-semibold", data.chance >= 0.6 ? "text-success" : data.chance >= 0.35 ? "text-gold" : "text-danger")}>
              {t.chance(data.chance)}
            </p>
          )}
          {data.loot && (
            <div className="text-sm">
              <p className="text-xs text-text-muted">{t.loot}</p>
              <p className="font-semibold">{goodsList(data.loot as Record<string, number>)}</p>
              <p className="text-[11px] text-text-muted">{t.lootNote(data.lootPct)}</p>
            </div>
          )}
          <p className="text-[11px] text-text-muted">{t.losses(data.winLossPct, data.loseLossPct)}</p>
          {data.attackPower === 0 ? (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-danger">{t.noFighters}</p>
              <Button asChild variant="secondary" className="min-h-11">
                <Link href="/play/crew">{t.toCrew}</Link>
              </Button>
            </div>
          ) : resting ? (
            <p className="text-sm text-text-muted" role="status">{t.resting(resting)}</p>
          ) : (
            <Button variant="danger" className="min-h-11" disabled={busy} onClick={attack}>
              <Swords aria-hidden /> {t.attack}
            </Button>
          )}
        </section>
      )}
    </div>
  );
}
