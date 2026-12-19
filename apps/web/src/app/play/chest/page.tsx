"use client";

import * as React from "react";
import Link from "next/link";
import { Gift, PackageOpen, Sparkles } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getChest, openChest } from "@/lib/api";
import type { ChestReward, ChestState } from "@/lib/types";
import { chestText as t, goodsList, styleText, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/game/error-state";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";
import { useNow } from "@/components/play/safehouse-lib";
import { feedback } from "@/lib/feedback";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

const RARITY: Record<ChestReward["rarity"], string> = {
  common: "border-border bg-surface",
  good: "border-rare/60 bg-rare/10",
  rare: "border-epic/60 bg-epic/10",
  legend: "border-legendary/70 bg-legendary/10",
};

function Reward({ r }: { r: ChestReward }) {
  return (
    <section className={cn("flex flex-col items-center gap-2 rounded-2xl border p-5 text-center", RARITY[r.rarity])}>
      <span className="rounded-full border border-current px-3 text-xs font-bold">{t.rarity[r.rarity]}</span>
      <p className="text-xs text-text-muted">{t.inside}</p>
      <p className="text-lg font-bold">{goodsList(r.goods)}</p>
      <p className="text-sm text-text-muted">{t.xp(r.xp)}</p>
      {r.cosmetic && (
        <div className="flex flex-col items-center gap-2">
          <p className="flex items-center gap-1 font-semibold text-legendary">
            <Sparkles className="size-4" aria-hidden /> {t.cosmetic(styleText.names[r.cosmetic] ?? r.cosmetic)}
          </p>
          <Button asChild variant="secondary" className="min-h-11">
            <Link href="/play/style">{t.wear}</Link>
          </Button>
        </div>
      )}
    </section>
  );
}

/** The free daily chest: one a game day, fish, goods, XP and sometimes a look. */
export default function ChestPage() {
  const shell = useShell();
  const now = useNow();
  const [data, setData] = React.useState<ChestState | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getChest().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const open = async () => {
    setBusy(true);
    feedback("tap");
    try {
      // A short shake before the lid opens; skipped for reduced motion by CSS.
      await new Promise((r) => setTimeout(r, 700));
      const res = await openChest();
      feedback(res.reward.rarity === "legend" ? "legend" : res.reward.rarity === "common" ? "open" : "coin");
      setData({ ready: false, today: res.reward, nextAt: res.nextAt });
      shell.refresh();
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

  const left = Date.parse(data.nextAt) > now ? timeLeft(data.nextAt) : null;

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />

      {data.ready ? (
        <section className="flex flex-col items-center gap-4 rounded-2xl border border-gold/50 bg-gold/5 p-6 text-center">
          <Gift className={cn("size-20 text-gold", busy && "motion-safe:animate-bounce")} aria-hidden />
          <Button variant="gold" size="lg" className="min-h-12 w-full" disabled={busy} onClick={open}>
            {busy ? t.opening : t.open}
          </Button>
        </section>
      ) : (
        <>
          <div className="flex flex-col items-center gap-1 text-center" role="status">
            <PackageOpen className="size-12 text-text-muted" aria-hidden />
            <p className="font-semibold">{t.opened}</p>
            {left && <p className="text-sm text-text-muted">{t.next(left)}</p>}
          </div>
          {data.today && <Reward r={data.today} />}
        </>
      )}
      <p className="text-[11px] text-text-muted">{t.odds}</p>
    </div>
  );
}
