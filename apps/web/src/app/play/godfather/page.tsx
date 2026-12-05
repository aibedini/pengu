"use client";

import * as React from "react";
import { Check, Crown, Lock } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimFavor, getGodfather } from "@/lib/api";
import type { FavorKey, Godfather } from "@/lib/types";
import { dateFa, districtName, favorText, godfatherText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { FightClock } from "@/components/play/fight-clock";
import { useShell } from "@/components/play/shell-data";

/** Handoff page 13: the godfather's favours, exactly as the API offers them. */
export default function GodfatherPage() {
  const shell = useShell();
  const [g, setG] = React.useState<Godfather | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<FavorKey | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      setG(await getGodfather());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t.failed);
    }
  }, []);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  async function claim(key: FavorKey) {
    if (pending) return;
    setPending(key);
    try {
      setG(await claimFavor(key));
      shell.refresh();
      toast.success(t.thanks);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : t.failed);
    } finally {
      setPending(null);
    }
  }

  const state = !g ? null : !g.night ? "none" : !g.eligible ? "forbidden" : g.claimed ? "active" : "available";

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/city" back="برگشت به شهر" title={t.title} />
      {error && !g ? (
        <ErrorState message={error} onRetry={load} />
      ) : !g ? (
        <div className="h-64 animate-pulse rounded-2xl bg-surface" aria-busy="true" />
      ) : (
        <>
          <section
            className="flex items-end gap-4 overflow-hidden rounded-2xl border border-gold/30 p-4"
            style={{ background: "radial-gradient(ellipse at 15% 80%, #4a3a22 0%, #172332 65%)" }}
          >
            <Art src="characters/godfather" size={99} className={cn("h-auto w-24 shrink-0", state === "none" && "opacity-40 grayscale")} />
            <div className="flex min-w-0 flex-col gap-1 pb-1">
              {g.night && g.districtName ? (
                <>
                  <p className="flex items-center gap-1.5 text-lg font-bold text-gold">
                    <Crown className="size-5" aria-hidden /> {t.holds(districtName(g.districtName))}
                  </p>
                  <p className="text-xs text-text-muted">{dateFa(g.night)}</p>
                </>
              ) : (
                <p className="text-sm">{t.noControl}</p>
              )}
            </div>
          </section>

          {state !== "none" && (
            <p className="flex items-center justify-between rounded-xl border border-border bg-surface px-3 py-2 text-xs">
              <span className="text-text-muted">{t.until}</span>
              <FightClock className="font-semibold tabular-nums" />
            </p>
          )}

          {state === "forbidden" && (
            <div className="flex flex-col gap-1 rounded-xl border border-border bg-surface p-4 text-sm">
              <p className="flex items-start gap-2">
                <Lock className="mt-0.5 size-4 shrink-0 text-text-muted" aria-hidden /> {t.forbidden}
              </p>
              <p className="text-xs text-text-muted">{t.forbiddenHint}</p>
            </div>
          )}
          {state === "available" && <p className="text-sm">{t.eligible}</p>}

          <ul className="flex flex-col gap-2">
              {g.favors.map((f) => {
                const txt = favorText(f);
                const taken = g.claimed === f.key;
                return (
                  <li
                    key={f.key}
                    className={cn(
                      "flex flex-col gap-2 rounded-xl border bg-surface p-4",
                      taken ? "border-gold" : "border-border",
                      state !== "available" && !taken && "opacity-60"
                    )}
                  >
                    <p className="flex items-center gap-2 text-sm font-semibold">
                      {taken && <Check className="size-4 text-gold" aria-hidden />}
                      {txt.name}
                      {taken && <span className="rounded bg-gold/15 px-1.5 text-[11px] text-gold">{t.claimed}</span>}
                    </p>
                    <p className="text-xs text-text-muted">{txt.about}</p>
                    {state === "available" && (
                      <Button
                        variant="gold"
                        className="min-h-11"
                        disabled={pending !== null}
                        aria-busy={pending === f.key}
                        onClick={() => claim(f.key)}
                      >
                        {pending === f.key ? "…" : t.pick}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
        </>
      )}
    </div>
  );
}
