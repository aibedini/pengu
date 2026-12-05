"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Shield, ShieldCheck, Swords, Users } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getRaidBoard, raidHideout, scoutHideout } from "@/lib/api";
import type { GoodKey, RaidBoard, RaidTarget, ScoutResult } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { compact, goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";

function lootText(loot: Record<string, number>) {
  const parts = Object.entries(loot)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => `${compact(v)} ${goodMeta[k as GoodKey]?.label.toLowerCase() ?? k}`);
  return parts.length > 0 ? parts.join(", ") : "nothing";
}

function timeLeft(iso: string | null) {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const m = Math.ceil(ms / 60000);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

export default function RaidsPage() {
  const router = useRouter();
  const [board, setBoard] = React.useState<RaidBoard | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState<string | null>(null);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBoard(await getRaidBoard());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the city."));
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  async function scout(t: RaidTarget) {
    setBusy(t.hideoutId);
    try {
      const r = await scoutHideout(t.hideoutId);
      if (r.success) toast.success(`Lookout back from ${t.name}`, { description: "The report is below." });
      else toast.error(`Your lookout was caught at ${t.name}`);
      setBoard(await getRaidBoard());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not scout");
    } finally {
      setBusy(null);
    }
  }

  async function raid(t: RaidTarget) {
    setBusy(t.hideoutId);
    try {
      const r = await raidHideout(t.hideoutId);
      if (r.won) toast.success(`Raid on ${t.name} worked`, { description: `Took ${lootText(r.loot)}. Lost ${r.muscleLost} muscle.` });
      else toast.error(`Raid on ${t.name} failed`, { description: `Lost ${r.muscleLost} muscle.` });
      setBoard(await getRaidBoard());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not raid");
    } finally {
      setBusy(null);
    }
  }

  if (loading && !board) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  if (error || !board) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const reportFor = (id: string): ScoutResult | undefined =>
    board.scoutReports.find((s) => s.hideoutId === id && s.success);
  const cooldown = timeLeft(board.nextRaidAt);
  const shield = timeLeft(board.shieldUntil);
  const tooSmall = board.headquarters < board.minHeadquarters;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">RAIDS</h1>
          <p className="text-xs text-text-muted">Steal goods from rival districts. Never coins.</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/crew">
            <Users /> Crew
          </Link>
        </Button>
      </header>

      <Card className="grid grid-cols-2 gap-3 p-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Attack</p>
          <p className="font-display text-lg font-semibold tabular-nums">{board.attackPower}</p>
          <p className="text-xs text-text-muted tabular-nums">{board.muscle} muscle</p>
        </div>
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Defence</p>
          <p className="font-display text-lg font-semibold tabular-nums">{board.defensePower}</p>
          <p className="text-xs text-text-muted tabular-nums">{compact(board.protected)} of each good is safe</p>
        </div>
        <div className="col-span-2 flex flex-wrap gap-2">
          <Badge variant="default">{board.lookouts} lookouts</Badge>
          {cooldown && <Badge variant="combat">Next raid in {cooldown}</Badge>}
          {shield && (
            <Badge variant="success">
              <ShieldCheck className="size-3" /> Protected for {shield}
            </Badge>
          )}
        </div>
      </Card>

      <section aria-label="Targets" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Rival hideouts</span>
        {tooSmall ? (
          <EmptyState
            icon={Shield}
            title={`Headquarters ${board.minHeadquarters} first`}
            description="Young families can't raid and can't be raided. Grow your headquarters to join in."
          />
        ) : board.targets.length === 0 ? (
          <EmptyState icon={Swords} title="No targets in range" description="Rivals near your size will show up here." />
        ) : (
          board.targets.map((t) => {
            const rep = reportFor(t.hideoutId)?.report;
            return (
              <Card key={t.hideoutId} className="flex flex-col gap-2 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
                    <Swords className="size-4" strokeWidth={1.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-semibold tracking-tight">{t.name}</p>
                    <p className="truncate text-[11px] text-text-muted">
                      {t.owner} · {t.districtName} · HQ {t.headquarters}
                    </p>
                  </div>
                </div>
                {rep && (
                  <p className="text-xs text-text-muted">
                    Last report: {rep.muscle} muscle, defence {rep.defensePower}, {compact(rep.protected)} safe ·{" "}
                    {lootText(rep.goods)}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null || board.lookouts < 1}
                    onClick={() => scout(t)}
                  >
                    <Eye /> Scout · {board.scoutFish} fish
                  </Button>
                  <Button size="sm" variant="combat" disabled={busy !== null || !board.canRaid} onClick={() => raid(t)}>
                    <Swords /> Raid
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </section>

      <section aria-label="Raid log" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Raid log</span>
        {board.raids.length === 0 ? (
          <EmptyState icon={Shield} title="No raids yet" />
        ) : (
          board.raids.map((r) => (
            <Card key={r.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  {r.role === "attacker" ? `You raided ${r.opponent}` : `${r.opponent} raided ${r.hideoutName}`}
                </p>
                <p className="text-[11px] text-text-muted">
                  {r.attackPower} vs {r.defensePower} · {r.muscleLost} muscle lost ·{" "}
                  {new Date(r.createdAt).toLocaleString()}
                </p>
                {Object.keys(r.loot).length > 0 && (
                  <p className="text-[11px] text-text-muted">Goods: {lootText(r.loot)}</p>
                )}
              </div>
              <Badge variant={r.won ? "success" : "danger"} className={cn("shrink-0")}>
                {r.won ? "Won" : "Lost"}
              </Badge>
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
