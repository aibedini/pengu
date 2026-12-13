"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Crosshair, HandCoins, ListChecks } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getBounties, huntBounty, placeBounty } from "@/lib/api";
import type { BountiesResponse, HuntResult } from "@/lib/types";
import { bountyText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { ReplayPlayer } from "@/components/game/replay-player";
import { BackHeader } from "@/components/play/back-header";
import { PlayerRow } from "@/components/play/player-row";
import { ShareButton } from "@/components/play/share-button";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);
const TABS = ["board", "place", "mine"] as const;
type Tab = (typeof TABS)[number];
const tabIcon = { board: Crosshair, place: HandCoins, mine: ListChecks };
const AMOUNTS = [50, 100, 200, 500, 1000];

const hoursLeft = (iso: string) => Math.max(0, Math.floor((new Date(iso).getTime() - Date.now()) / 3_600_000));

export default function BountiesPage() {
  const router = useRouter();
  const params = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = (TABS as readonly string[]).includes(raw ?? "") ? (raw as Tab) : "board";
  const preset = params.get("target");
  const shell = useShell();
  const [data, setData] = React.useState<BountiesResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [last, setLast] = React.useState<HuntResult | null>(null);
  const [amount, setAmount] = React.useState<Record<string, number>>({});

  const load = React.useCallback(() => getBounties().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const hunt = async (username: string) => {
    setBusy(username);
    try {
      const r = await huntBounty(username);
      setLast(r);
      if (r.result === "WIN") toast.success(r.bounty > 0 ? t.won(r.bounty) : t.wonNoBounty);
      else toast(r.result === "DRAW" ? t.draw : t.lost);
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(null);
    }
  };

  const place = async (username: string) => {
    const fish = amount[username] ?? 100;
    setBusy(username);
    try {
      await placeBounty(username, fish);
      toast.success(t.placed(username, fish));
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

  const targets = data ? [...data.targets].sort((a, b) => (a.username === preset ? -1 : b.username === preset ? 1 : 0)) : [];

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      <div role="tablist" className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
        {TABS.map((k) => {
          const Icon = tabIcon[k];
          return (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => router.replace(`/play/bounties?tab=${k}`, { scroll: false })}
              className={cn("flex min-h-11 items-center justify-center gap-1 rounded-lg text-sm", tab === k ? "bg-gold text-on-gold font-semibold" : "text-text-muted")}
            >
              <Icon className="size-4" aria-hidden /> {t.tabs[k]}
            </button>
          );
        })}
      </div>

      {data && data.onMe > 0 && (
        <p className="rounded-xl border border-combat/40 bg-combat/10 p-3 text-sm text-combat">{t.onMe(data.onMe)}</p>
      )}

      {!data ? (
        <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : tab === "board" ? (
        <>
          <p className="text-xs text-text-muted">{t.rulesHunt(data.rules.cutPct, data.rules.claimsPerDay)}</p>
          <p className="text-xs">
            {t.ticketsLeft(data.ticketsLeft)} • {t.claimsLeft(data.claimsLeft)}
          </p>
          {last && (
            <section className="flex flex-col gap-2 rounded-2xl border border-border bg-surface p-3">
              <p className="text-sm font-semibold">{t.vs(last.target.username, last.target.level)}</p>
              <p className="text-sm">
                {last.result === "WIN" ? (last.bounty > 0 ? t.won(last.bounty) : t.wonNoBounty) : last.result === "DRAW" ? t.draw : t.lost}
              </p>
              <p className="text-xs text-text-muted">{t.street(last.fish, last.xp)}</p>
              <ReplayPlayer events={last.events} result={last.result} />
              {last.result === "WIN" && <ShareButton kind="street" id={last.id} />}
            </section>
          )}
          {data.board.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noBoard}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.board.map((b) => (
                <PlayerRow key={b.username} p={b} extra={`${t.count(b.bounties)} • ${t.endsIn(hoursLeft(b.expiresAt))}`}>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-sm font-bold text-gold">{t.fish(b.fish)}</span>
                    <Button
                      size="sm"
                      variant={b.canHunt ? "danger" : "secondary"}
                      className="min-h-11"
                      disabled={!b.canHunt || busy !== null || data.ticketsLeft <= 0 || data.claimsLeft <= 0}
                      onClick={() => hunt(b.username)}
                    >
                      <Crosshair aria-hidden /> {b.triedToday ? t.tried : b.canHunt ? t.hunt : t.tooWeak}
                    </Button>
                  </div>
                </PlayerRow>
              ))}
            </ul>
          )}
        </>
      ) : tab === "place" ? (
        <>
          <p className="text-xs text-text-muted">{t.rulesPlace(data.rules.minFish, data.rules.maxFish, data.rules.hours, data.rules.placePerDay)}</p>
          <p className="text-xs">{t.placeLeft(data.placeLeft)}</p>
          {targets.length === 0 ? (
            <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noTargets}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {targets.map((p) => (
                <li key={p.username} className={cn("flex flex-col gap-2 rounded-xl", p.username === preset && "ring-2 ring-gold")}>
                  <ul>
                    <PlayerRow p={p}>
                      {p.open && <span className="shrink-0 text-xs text-gold">{t.alreadyOpen}</span>}
                    </PlayerRow>
                  </ul>
                  {!p.open && (
                    <div className="flex items-center gap-2 px-1">
                      <label className="flex-1">
                        <span className="sr-only">{t.amount}</span>
                        <select
                          className="min-h-11 w-full rounded-lg border border-border bg-surface px-2 text-sm"
                          value={amount[p.username] ?? 100}
                          onChange={(e) => setAmount((a) => ({ ...a, [p.username]: Number(e.target.value) }))}
                        >
                          {AMOUNTS.map((n) => (
                            <option key={n} value={n}>
                              {t.fish(n)}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button variant="gold" className="min-h-11" disabled={busy !== null || data.placeLeft <= 0} onClick={() => place(p.username)}>
                        <HandCoins aria-hidden /> {t.place}
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : data.mine.length === 0 ? (
        <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.noMine}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.mine.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface p-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-semibold"><bdi>{m.target}</bdi></p>
                <p className="text-xs text-text-muted">
                  {m.status === "CLAIMED" && m.hunter ? t.hunter(m.hunter) : m.status === "OPEN" ? t.endsIn(hoursLeft(m.expiresAt)) : t.status[m.status]}
                </p>
              </div>
              <div className="shrink-0 text-end">
                <p className="font-bold text-gold">{t.fish(m.fish)}</p>
                <p className="text-xs text-text-muted">{t.status[m.status]}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
