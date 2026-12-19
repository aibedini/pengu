"use client";

import * as React from "react";
import Link from "next/link";
import { Crown, Flame, Footprints, Skull, Trophy } from "lucide-react";

import { getHallOfFame } from "@/lib/api";
import type { FameEntry, HallOfFame } from "@/lib/types";
import { hallText as t, leagueName, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";

const MEDAL = ["text-gold", "text-slate-300", "text-amber-600"];

function Board({ title, icon: Icon, rows, unit }: { title: string; icon: typeof Trophy; rows: FameEntry[]; unit: string }) {
  return (
    <section className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
      <h2 className="flex items-center gap-2 text-sm font-bold">
        <Icon className="size-4 text-gold" aria-hidden /> {title}
      </h2>
      {rows.length === 0 ? (
        <p className="text-xs text-text-muted">{t.empty}</p>
      ) : (
        <ol className="flex flex-col gap-1">
          {rows.map((e) => (
            <li key={e.username} className="flex min-h-9 items-center gap-2 text-sm">
              <span className={cn("w-6 text-center font-bold tabular-nums", MEDAL[e.rank - 1] ?? "text-text-muted")}>{num(e.rank)}</span>
              <Link href={`/play/player/${encodeURIComponent(e.username)}`} className="min-w-0 flex-1 truncate hover:underline">
                <bdi>{e.username}</bdi>
              </Link>
              <span className="tabular-nums">
                {num(e.value)} <span className="text-[11px] text-text-muted">{unit}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

/** Hall of fame: season podiums and all-time records, all from settled results. */
export default function HallPage() {
  const [data, setData] = React.useState<HallOfFame | null>(null);
  const [failed, setFailed] = React.useState(false);
  const load = React.useCallback(() => getHallOfFame().then(setData, () => setFailed(true)), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (failed && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState onRetry={() => { setFailed(false); void load(); }} />
      </div>
    );
  }
  if (!data) return <div className="m-4 h-80 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      <p className="text-xs text-text-muted">{t.champNote}</p>

      <section aria-labelledby="seasons-h" className="flex flex-col gap-2">
        <h2 id="seasons-h" className="flex items-center gap-2 text-sm font-bold">
          <Crown className="size-4 text-gold" aria-hidden /> {t.seasons}
        </h2>
        {data.seasons.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-text-muted">{t.noSeasons}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {data.seasons.map((s) => (
              <li key={s.season} className="rounded-xl border border-gold/30 bg-gold/5 p-3">
                <p className="mb-2 text-xs font-semibold text-gold">{t.season(s.season)}</p>
                <ol className="grid grid-cols-3 gap-2 text-center">
                  {s.top.map((e) => (
                    <li key={e.username} className="flex flex-col items-center gap-0.5 rounded-lg bg-background/40 p-2">
                      <Trophy className={cn("size-5", MEDAL[e.rank - 1])} aria-hidden />
                      <Link href={`/play/player/${encodeURIComponent(e.username)}`} className="w-full truncate text-xs font-semibold hover:underline">
                        <bdi>{e.username}</bdi>
                      </Link>
                      <span className="text-[10px] text-text-muted">
                        {e.league ? `${leagueName[e.league] ?? e.league} • ` : ""}
                        {t.points(e.value)}
                      </span>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Board title={t.titles} icon={Crown} rows={data.titles} unit={t.titlesUnit} />
      <Board title={t.bestStreaks} icon={Flame} rows={data.bestStreaks} unit={t.streakUnit} />
      <Board title={t.raidKings} icon={Footprints} rows={data.raidKings} unit={t.raidUnit} />
      <Board title={t.bossSlayers} icon={Skull} rows={data.bossSlayers} unit={t.bossUnit} />
    </div>
  );
}
