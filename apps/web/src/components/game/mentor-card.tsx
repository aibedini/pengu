"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Check, GraduationCap } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimMentor, getMentor } from "@/lib/api";
import type { Mentor } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** Nonno Frost's starter missions. Hidden once all ten are claimed. */
export function MentorCard({ className }: { className?: string }) {
  const [mentor, setMentor] = React.useState<Mentor | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    getMentor()
      .then((m) => live && setMentor(m))
      .catch(() => live && setMentor(null));
    return () => {
      live = false;
    };
  }, []);

  async function claim() {
    setBusy(true);
    try {
      const res = await claimMentor();
      setMentor(res.mentor);
      toast.success("Mission done", { description: `+${res.rewardFish} fish, +${res.rewardXp} XP` });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not claim");
    } finally {
      setBusy(false);
    }
  }

  if (!mentor || mentor.finished || !mentor.current) return null;
  const cur = mentor.current;

  return (
    <Card className={cn("flex flex-col gap-3 border-ice/30 p-4", className)}>
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
          <GraduationCap className="size-5 text-ice" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
            Nonno Frost · mission {mentor.step + 1}/{mentor.steps.length}
          </p>
          <p className="font-display text-sm font-semibold tracking-tight">{cur.title}</p>
          <p className="text-xs italic text-text-muted">“{cur.line}”</p>
          <p className="mt-1 text-xs">{cur.goal}</p>
        </div>
      </div>
      <Progress value={(mentor.step / mentor.steps.length) * 100} />
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs tabular-nums text-text-muted">
          Reward: {cur.rewardFish} fish · {cur.rewardXp} XP
        </span>
        {mentor.ready ? (
          <Button size="sm" disabled={busy} onClick={claim}>
            <Check /> Claim
          </Button>
        ) : (
          <Button asChild size="sm" variant="secondary">
            <Link href={cur.href}>
              Go <ArrowRight />
            </Link>
          </Button>
        )}
      </div>
    </Card>
  );
}
