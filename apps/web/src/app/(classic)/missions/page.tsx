"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Gift, Swords } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimMission, getMissions } from "@/lib/api";
import type { MissionBoard } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { MissionRow } from "@/components/game/mission-row";
import { missionText, num, timeLeft } from "@/lib/fa";

export default function MissionsPage() {
  const router = useRouter();
  const [data, setData] = React.useState<MissionBoard | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      setData(await getMissions());
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  async function claim(key: string) {
    setBusy(key);
    try {
      const m = await claimMission(key);
      toast.success("آفرین! جایزه‌ات رو گرفتی", { description: `${num(m.fish)} ماهی و ${num(m.xp)} تجربه` });
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "نشد جایزه رو بگیری. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  if (error) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  const dailyLeft = timeLeft(data.daily[0]?.resetsAt);
  const weeklyLeft = timeLeft(data.chest.resetsAt);
  const chest = data.chest;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">مأموریت‌ها</h1>
          <p className="text-xs text-text-muted">هر روز و هر هفته کارای تازه. جایزه‌شون ماهی و تجربه‌ست.</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/battle">
            <Swords /> دعوا
          </Link>
        </Button>
      </header>

      <section aria-label="مأموریت‌های امروز" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
          امروز {dailyLeft && `• ${dailyLeft} دیگه عوض می‌شه`}
        </span>
        {data.daily.map((m) => (
          <MissionRow key={m.key} m={m} busy={busy === m.key} onClaim={claim} />
        ))}
      </section>

      <section aria-label="مأموریت‌های هفته" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
          این هفته {weeklyLeft && `• ${weeklyLeft} دیگه عوض می‌شه`}
        </span>
        <Card className={`flex flex-col gap-2 p-4 ${chest.ready ? "border-cash-coin/50 bg-cash-coin/10" : "border-cash-coin/20"}`}>
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-cash-coin/40 bg-cash-coin/10 text-cash-coin">
              <Gift className="size-5" strokeWidth={1.5} />
            </span>
            <div className="flex-1">
              <p className="font-semibold">صندوق هفته</p>
              <p className="text-xs text-text-muted">
                {missionText.weekly_chest} • {num(chest.fish)} ماهی و {num(chest.xp)} تجربه
              </p>
            </div>
          </div>
          <Progress value={(chest.progress / chest.target) * 100} />
          {chest.claimed ? (
            <p className="text-xs text-ice">صندوق این هفته رو باز کردی. هفته‌ی بعد یکی دیگه!</p>
          ) : chest.ready ? (
            <Button disabled={busy === chest.key} onClick={() => claim(chest.key)}>
              <Gift /> صندوق رو باز کن
            </Button>
          ) : (
            <p className="text-xs text-text-muted tabular-nums">
              {num(chest.progress)} از {num(chest.target)} تا
            </p>
          )}
        </Card>
        {data.weekly.map((m) => (
          <MissionRow key={m.key} m={m} busy={busy === m.key} onClaim={claim} />
        ))}
      </section>
    </main>
  );
}
