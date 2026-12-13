"use client";

import * as React from "react";
import Link from "next/link";
import { Gift, PartyPopper, Trophy } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimEvent, getEvents, getEventTop } from "@/lib/api";
import type { EventsResponse, GameEvent } from "@/lib/types";
import { eventText as t, num, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

export default function EventsPage() {
  const [data, setData] = React.useState<EventsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const load = React.useCallback(() => getEvents().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      {!data ? (
        <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : data.events.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.none}</p>
      ) : (
        <>
          <p className="text-xs text-text-muted">{t.rewards(data.rewards.goalFish, data.rewards.topN, data.rewards.topFish)}</p>
          <ul className="flex flex-col gap-3">
            {data.events.map((e) => (
              <EventCard key={e.id} e={e} reload={load} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function EventCard({ e, reload }: { e: GameEvent; reload: () => void }) {
  const shell = useShell();
  const [busy, setBusy] = React.useState(false);
  const [top, setTop] = React.useState<{ username: string; points: number }[] | null>(null);
  const k = t.kinds[e.kind];
  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimEvent(e.id);
      toast.success(t.claimedToast(r.fish));
      shell.refresh();
      reload();
    } catch (err) {
      toast.error(msg(err));
    } finally {
      setBusy(false);
    }
  };
  const showTop = async () => {
    try {
      setTop((await getEventTop(e.id)).top);
    } catch (err) {
      toast.error(msg(err));
    }
  };
  const when = e.state === "UPCOMING" ? t.startsIn(timeLeft(e.startsAt) ?? "") : e.state === "RUNNING" ? t.endsIn(timeLeft(e.endsAt) ?? "") : null;

  return (
    <li className={cn("flex flex-col gap-2 rounded-2xl border p-4", e.state === "RUNNING" ? "border-gold/50 bg-gold/5" : "border-border bg-surface")}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-2 font-bold">
          <PartyPopper className="size-4 text-gold" aria-hidden /> <bdi>{e.title}</bdi>
        </p>
        <span className="shrink-0 rounded-full bg-surface-elevated px-2 py-0.5 text-xs">{t.state[e.state]}</span>
      </div>
      <p className="text-sm">{t.boost(k?.what ?? e.kind, e.multiplier)}</p>
      <p className="text-xs text-text-muted">{k?.how}</p>
      {when && <p className="text-xs text-text-muted">{when}</p>}
      {e.state !== "UPCOMING" && (
        <p className="text-sm">
          {t.points(e.points, e.goal)}
          {e.rank > 0 && <> • {t.rank(e.rank, e.players)}</>}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {e.state === "RUNNING" && k && (
          <Button asChild variant="gold" className="min-h-11 flex-1">
            <Link href={k.href}>{t.go}</Link>
          </Button>
        )}
        {e.canClaim && (
          <Button variant="gold" className="min-h-11 flex-1" disabled={busy} onClick={claim}>
            <Gift aria-hidden /> {t.claim}
          </Button>
        )}
        {e.claimedAt && <span className="self-center text-xs text-success">{t.claimed}</span>}
        {e.state !== "UPCOMING" && (
          <Button variant="secondary" className="min-h-11" onClick={showTop}>
            <Trophy aria-hidden /> {t.top}
          </Button>
        )}
      </div>
      {top && (
        <ol className="flex flex-col gap-1 text-sm">
          {top.map((r, i) => (
            <li key={r.username} className="flex justify-between rounded-lg bg-background/40 px-2 py-1">
              <span>
                {num(i + 1)}. <bdi>{r.username}</bdi>
              </span>
              <span className="text-gold">{num(r.points)}</span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}
