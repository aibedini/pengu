"use client";

import * as React from "react";
import { Factory, Fish } from "lucide-react";
import { toast } from "sonner";

import { ApiError, donateToWorks, getDistrictWorks } from "@/lib/api";
import type { DistrictWorks } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { compact, goodMeta } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { districtName, num } from "@/lib/fa";

const amounts = [100, 500, 2000];

/** The district's shared project: every family pays fish in, every family earns more of the district good. */
export function DistrictWorksCard({ className }: { className?: string }) {
  const [works, setWorks] = React.useState<DistrictWorks | null>(null);
  const [busy, setBusy] = React.useState<number | null>(null);

  React.useEffect(() => {
    let live = true;
    getDistrictWorks()
      .then((w) => live && setWorks(w))
      .catch(() => live && setWorks(null));
    return () => {
      live = false;
    };
  }, []);

  async function donate(fish: number) {
    setBusy(fish);
    try {
      const res = await donateToWorks(fish);
      setWorks(res.works);
      if (res.leveledUp) {
        toast.success(`ساخت‌وساز محله رسید به سطح ${num(res.works.level)}`, {
          description: `حالا همه‌ی خانواده‌های اینجا ${num(res.works.bonusPct)}٪ ${goodMeta[res.works.racket].label} بیشتر درمیارن.`,
        });
      } else {
        toast.success(`${compact(fish)} ماهی به ساخت‌وساز محله دادی. دمت گرم!`);
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "ماهی نرسید. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  if (!works) return null;
  const good = goodMeta[works.racket].label;
  const pct = works.nextCost ? Math.min(100, (works.progress / works.nextCost) * 100) : 100;

  return (
    <Card className={cn("flex flex-col gap-3 p-4", className)}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
          <Factory className="size-5 text-ice" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-sm font-semibold tracking-tight">
            ساخت‌وساز {districtName(works.districtName)} • سطح {num(works.level)}
          </p>
          <p className="text-xs text-text-muted">
            همه‌ی خانواده‌های اینجا {num(works.bonusPct)}٪ {good} بیشتر درمیارن.
            {works.nextCost !== null && ` سطح بعد: ${num(works.nextBonusPct)}٪.`}
          </p>
        </div>
      </div>
      {works.nextCost !== null ? (
        <>
          <div className="flex flex-col gap-1">
            <Progress value={pct} />
            <span className="flex justify-between text-[11px] tabular-nums text-text-muted">
              <span>
                {compact(works.progress)} از {compact(works.nextCost)} ماهی
              </span>
              <span>سهم تو: {compact(works.myFish)}</span>
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {amounts.map((a) => (
              <Button key={a} size="sm" variant="secondary" disabled={busy !== null} onClick={() => donate(a)}>
                <Fish /> {compact(a)}
              </Button>
            ))}
          </div>
        </>
      ) : (
        <p className="text-xs text-text-muted">ساخت‌وساز محله تموم شده. دیگه چیزی برای ساختن نمونده.</p>
      )}
      {works.topDonors.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">بیشترین کمک‌ها</span>
          <ol className="flex flex-col gap-0.5 text-xs">
            {works.topDonors.slice(0, 5).map((d, i) => (
              <li key={d.username} className="flex justify-between tabular-nums">
                <span>
                  <span className="text-text-muted">{num(i + 1)}.</span> {d.username}
                </span>
                <span className="text-text-muted">{compact(d.fish)} ماهی</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </Card>
  );
}
