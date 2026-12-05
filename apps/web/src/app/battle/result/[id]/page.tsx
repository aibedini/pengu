"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, CircleHelp, Lightbulb, SearchX } from "lucide-react";

import { ApiError, getFight } from "@/lib/api";
import type { FightDetail } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { FightAnalysisCard } from "@/components/game/fight-analysis";
import { RevengeButton } from "@/components/game/revenge-button";
import { FightResult } from "@/components/game/fight-result";
import { LoadingState } from "@/components/game/loading-state";
import { ReplayPlayer } from "@/components/game/replay-player";
import { fightNote } from "@/lib/fa";

export default function FightResultPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = React.use(params);
  const router = useRouter();
  const [fight, setFight] = React.useState<FightDetail | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFight(await getFight(id));
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err
          : new ApiError(0, "NETWORK")
      );
    } finally {
      setLoading(false);
    }
  }, [id]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  React.useEffect(() => {
    if (error?.status === 401) router.replace("/dev-login");
  }, [error, router]);

  if (loading && !fight) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={3} />
      </main>
    );
  }

  if (error?.status === 404) {
    return (
      <main className="flex flex-1 flex-col justify-center gap-4 px-4 py-6">
        <EmptyState
          icon={SearchX}
          title="این دعوا پیدا نشد"
          description="فیلمی از این دعوا نداریم."
        />
        <Button asChild variant="secondary">
          <Link href="/battle">
            <ArrowLeft /> برگرد به دعوا
          </Link>
        </Button>
      </main>
    );
  }

  if (error && error.status !== 401) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={refetch} />
      </main>
    );
  }

  if (!fight) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 py-6">
        <LoadingState rows={2} />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">نتیجه</h1>
        <Button asChild variant="ghost" size="sm">
          <Link href="/battle">
            <ArrowLeft /> دعوا
          </Link>
        </Button>
      </header>

      <FightResult fight={fight.summary} />

      {fight.events.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
            فیلم دعوا
          </h2>
          <ReplayPlayer events={fight.events} result={fight.summary.result} />
        </section>
      )}

      {fight.explanation.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.2em] text-text-muted">
            <CircleHelp className="size-3.5" /> چرا این‌جوری شد؟
          </h2>
          <Card className="flex flex-col gap-2 p-4">
            {fight.explanation.map((line, i) => (
              <p key={i} className="flex gap-2 text-sm leading-relaxed text-text-muted">
                <span className="mt-2 size-1 shrink-0 rounded-full bg-ice" />
                {fightNote(line)}
              </p>
            ))}
          </Card>
        </section>
      )}

      {fight.recommendation && (
        <Card className="flex items-start gap-3 border-ice/30 p-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
            <Lightbulb className="size-4" strokeWidth={1.5} />
          </span>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
              یه نکته برای دفعه‌ی بعد
            </p>
            <p className="mt-1 text-sm leading-relaxed">{fightNote(fight.recommendation)}</p>
          </div>
        </Card>
      )}

      <FightAnalysisCard fightId={fight.summary.id} />

      {fight.summary.result === "LOSS" && <RevengeButton fightId={fight.summary.id} />}

      <Button asChild size="lg">
        <Link href="/home">
          برگرد خونه <ArrowRight />
        </Link>
      </Button>

      <p className="pb-2 text-center text-xs text-text-muted">
        <Link href={`/battle/verify/${fight.summary.id}`} className="underline underline-offset-4">
          این نتیجه رو خودت چک کن
        </Link>
        <span className="block font-mono text-[10px] text-text-muted/60">نسخه‌ی قوانین {fight.configVersion}</span>
      </p>
    </main>
  );
}
