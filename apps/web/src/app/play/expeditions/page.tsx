"use client";

import * as React from "react";
import { Compass, Lock, PackageCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimExpedition, getExpeditions, startExpedition } from "@/lib/api";
import type { ExpeditionsResponse } from "@/lib/types";
import { expeditionText as t, goodsList, styleText, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";
import { useNow } from "@/components/play/safehouse-lib";
import { feedback } from "@/lib/feedback";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);
const destName = (k: string) => t.dests[k]?.name ?? k;

/** Penguin expeditions: one timed trip at a time, rewards decided by the server. */
export default function ExpeditionsPage() {
  const shell = useShell();
  const now = useNow();
  const [data, setData] = React.useState<ExpeditionsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getExpeditions().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const go = async (dest: string) => {
    setBusy(true);
    try {
      setData(await startExpedition(dest));
      feedback("tap");
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const claim = async () => {
    setBusy(true);
    try {
      const r = await claimExpedition();
      feedback(r.reward.cosmetic ? "legend" : "coin");
      toast.success(t.got, { description: goodsList(r.reward.goods) });
      if (r.reward.cosmetic) toast.success(t.found(styleText.names[r.reward.cosmetic] ?? r.reward.cosmetic), { duration: 8000 });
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

  const cur = data.current;
  const back = cur && (cur.back || Date.parse(cur.endsAt) <= now);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      {cur ? (
        <section className={cn("flex flex-col items-center gap-3 rounded-2xl border p-5 text-center", back ? "border-gold/60 bg-gold/10" : "border-ice/40 bg-ice/5")}>
          {back ? <PackageCheck className="size-12 text-gold" aria-hidden /> : <Compass className="size-12 text-ice motion-safe:animate-spin [animation-duration:6s]" aria-hidden />}
          {back ? (
            <>
              <p className="text-lg font-bold">{t.back(destName(cur.dest))}</p>
              <p className="text-sm text-text-muted">{t.stories[cur.story % t.stories.length]}</p>
              {cur.reward && <p className="font-semibold">{goodsList(cur.reward.goods)}</p>}
              <Button variant="gold" size="lg" className="min-h-12 w-full" disabled={busy} onClick={claim}>
                {t.claim}
              </Button>
            </>
          ) : (
            <>
              <p className="text-lg font-bold">{t.away(destName(cur.dest))}</p>
              <p className="text-sm text-text-muted" role="timer">
                {t.backIn(timeLeft(cur.endsAt) ?? "")}
              </p>
            </>
          )}
        </section>
      ) : (
        <section aria-labelledby="pick-h" className="flex flex-col gap-2">
          <h2 id="pick-h" className="text-sm font-bold">{t.pick}</h2>
          <p className="text-xs text-text-muted">{t.note}</p>
          <ul className="flex flex-col gap-2">
            {data.destinations.map((d) => (
              <li key={d.key} className={cn("flex flex-col gap-2 rounded-xl border bg-surface p-3", d.locked ? "border-border opacity-70" : "border-border")}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">{destName(d.key)}</p>
                    <p className="text-xs text-text-muted">{t.dests[d.key]?.about}</p>
                  </div>
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px]">{t.time(d.minutes)}</span>
                </div>
                <p className="text-xs">
                  {t.gets(d.fish)} {d.racket > 0 && t.getsRacket(d.racket)} {d.rare > 0 && t.getsRare(d.rare)} • {t.getsXp(d.xp)}
                  {d.rareFind && (
                    <span className="ms-1 inline-flex items-center gap-0.5 text-legendary">
                      <Sparkles className="size-3" aria-hidden /> {t.rareFind}
                    </span>
                  )}
                </p>
                {d.locked ? (
                  <p className="flex items-center gap-1 text-xs text-text-muted">
                    <Lock className="size-3" aria-hidden /> {t.locked(d.minLevel)}
                  </p>
                ) : (
                  <Button variant="secondary" className="min-h-11" disabled={busy} onClick={() => go(d.key)}>
                    {t.go}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {data.history.length > 0 && (
        <section aria-labelledby="hist-h" className="flex flex-col gap-2">
          <h2 id="hist-h" className="text-sm font-bold">{t.history}</h2>
          <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-surface">
            {data.history.map((h) => (
              <li key={h.id} className="flex min-h-11 items-center justify-between gap-2 px-3 py-2 text-xs">
                <span className="font-semibold">{destName(h.dest)}</span>
                <span className="text-text-muted">{h.reward ? goodsList(h.reward.goods) : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
