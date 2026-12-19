"use client";

import * as React from "react";
import { Crown, Skull, Swords } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getBoss, hitBoss } from "@/lib/api";
import type { BossResponse } from "@/lib/types";
import { bossText as t, num, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

/** The weekly district boss: everyone in the district hits it together. */
export default function BossPage() {
  const shell = useShell();
  const me = shell.me?.user.username ?? "";
  const [data, setData] = React.useState<BossResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [shake, setShake] = React.useState(false);
  const load = React.useCallback(() => getBoss().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const hit = async () => {
    setBusy(true);
    try {
      const r = await hitBoss();
      setShake(true);
      setTimeout(() => setShake(false), 400);
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(60);
      toast.success(t.damage(r.damage));
      if (r.killed) toast.success(t.killed, { duration: 8000 });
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

  const b = data.boss;
  const pct = (b.hp / b.maxHp) * 100;
  const dead = b.defeatedAt !== null || b.hp === 0;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      <section className={cn("flex flex-col items-center gap-3 rounded-2xl border p-5 text-center", dead ? "border-success/40 bg-success/5" : "border-combat/50 bg-combat/5")}>
        <div className={cn("flex size-20 items-center justify-center rounded-full bg-background/60 motion-safe:transition-transform", shake && "motion-safe:scale-90")}>
          {dead ? <Crown className="size-10 text-gold" aria-hidden /> : <Skull className="size-10 text-combat" aria-hidden />}
        </div>
        <h2 className="text-xl font-bold">{t.names[b.kind] ?? b.kind}</h2>
        <div className="w-full">
          <div className="flex justify-between text-xs text-text-muted">
            <span>{t.hp}</span>
            <bdi className="tabular-nums">{num(b.hp)} / {num(b.maxHp)}</bdi>
          </div>
          <div className="mt-1 h-3 overflow-hidden rounded-full bg-background" role="meter" aria-valuenow={b.hp} aria-valuemin={0} aria-valuemax={b.maxHp}>
            <div className="h-full rounded-full bg-combat motion-safe:transition-all" style={{ inlineSize: `${pct}%` }} />
          </div>
        </div>
        {dead ? (
          <p className="font-semibold text-success">{t.defeated}</p>
        ) : (
          <>
            <p className="text-xs text-text-muted">{t.endsIn(timeLeft(b.endsAt) ?? "")}</p>
            <p className="text-sm">{t.hitsLeft(data.hitsLeft, data.hitsPerDay)}</p>
            <Button variant="danger" size="lg" className="min-h-12 w-full" disabled={busy || data.hitsLeft === 0} onClick={hit}>
              <Swords aria-hidden /> {data.hitsLeft === 0 ? t.noHits : t.hit}
            </Button>
            <p className="text-[11px] text-text-muted">{t.hitNote(data.hitFish)}</p>
            <p className="text-[11px] text-text-muted">{t.yourAttack(data.attackPower, data.bossPct)}</p>
          </>
        )}
        <p className="text-xs text-gold">{t.pot(data.pot)}</p>
        {data.me.damage > 0 && <p className="text-xs">{t.yourDamage(data.me.damage)}</p>}
      </section>

      <section aria-labelledby="boss-board" className="flex flex-col gap-2">
        <h2 id="boss-board" className="text-sm font-semibold">{t.board}</h2>
        {data.board.length === 0 ? (
          <p className="text-sm text-text-muted">{t.empty}</p>
        ) : (
          <ol className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {data.board.map((h, i) => (
              <li key={h.username} className={cn("flex min-h-11 items-center gap-3 px-3 py-2 text-sm", h.username === me && "bg-ice/10")}>
                <span className="w-6 text-center font-bold tabular-nums text-text-muted">{num(i + 1)}</span>
                <bdi className="flex-1 font-semibold">{h.username}{h.username === me ? ` (${t.you})` : ""}</bdi>
                <span className="tabular-nums">{num(h.damage)}</span>
                {h.reward !== null && <span className="text-xs text-gold">{t.reward(h.reward)}</span>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
