"use client";

import * as React from "react";
import Link from "next/link";
import { Trophy } from "lucide-react";

import { getRankings } from "@/lib/api";
import type { RankBoardKey, RankEntry, RankingsResponse } from "@/lib/types";
import { boardText as t, dateTimeFa, num } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";

const PODIUM = ["text-gold", "text-slate-300", "text-amber-600"];

function Row({ e, board }: { e: RankEntry; board: RankBoardKey }) {
  const name = board === "families" ? `${e.name} [${e.tag ?? ""}]` : e.name;
  return (
    <li className={cn("flex min-h-12 items-center gap-3 px-3 py-2", e.isMine && "bg-ice/10")} aria-current={e.isMine ? "true" : undefined}>
      <span className={cn("w-8 shrink-0 text-center text-base font-bold tabular-nums", e.rank <= 3 ? PODIUM[e.rank - 1] : "text-text-muted")}>
        {num(e.rank)}
      </span>
      <p className="flex min-w-0 flex-1 items-center gap-2 truncate text-sm font-semibold">
        {board === "families" ? (
          <bdi className="truncate">{name}</bdi>
        ) : (
          <Link href={`/play/player/${encodeURIComponent(e.name)}`} className="truncate hover:underline">
            <bdi>{name}</bdi>
          </Link>
        )}
        {e.isMine && <span className="rounded-full border border-ice/50 px-2 text-[10px] text-ice">{t.you}</span>}
      </p>
      <span className="shrink-0 text-sm font-bold tabular-nums">
        <bdi>{num(e.value)}</bdi> <span className="text-[11px] font-normal text-text-muted">{t.unit[board]}</span>
      </span>
    </li>
  );
}

/** One of the non-fight boards (raiders, builders, …). Ranks come from the server. */
export function RankBoard({ board }: { board: RankBoardKey }) {
  const [data, setData] = React.useState<RankingsResponse | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [reload, setReload] = React.useState(0);

  React.useEffect(() => {
    let live = true;
    getRankings(board).then(
      (d) => live && (setData(d), setFailed(false)),
      () => live && setFailed(true)
    );
    return () => {
      live = false;
    };
  }, [board, reload]);

  if (failed) return <ErrorState onRetry={() => { setFailed(false); setReload((n) => n + 1); }} />;
  if (!data) return <LoadingState rows={6} />;

  const inList = data.entries.some((e) => e.isMine);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-text-muted">
        {t.boardNote[board]}
        {data.resetsAt && <> • {t.resets(dateTimeFa(data.resetsAt))}</>}
      </p>
      {data.entries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border p-8 text-center">
          <Trophy className="size-8 text-text-muted" aria-hidden />
          <p className="font-semibold">{t.empty}</p>
        </div>
      ) : (
        <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
          {data.entries.map((e) => (
            <Row key={`${e.rank}-${e.name}`} e={e} board={board} />
          ))}
        </ol>
      )}
      {!inList && (
        <section aria-label={t.yourPlace} className="sticky bottom-24 rounded-xl border border-ice/50 bg-surface-elevated/95 backdrop-blur lg:bottom-4">
          {data.me ? (
            <>
              <p className="px-3 pt-2 text-[11px] text-text-muted">{t.outside}</p>
              <ol>
                <Row e={{ ...data.me, isMine: true }} board={board} />
              </ol>
            </>
          ) : (
            <p className="p-3 text-sm text-text-muted">{board === "families" ? t.noFamily : t.notOnBoard}</p>
          )}
        </section>
      )}
    </div>
  );
}
