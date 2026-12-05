"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Target } from "lucide-react";

import { getMissions } from "@/lib/api";
import type { MissionBoard } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { num } from "@/lib/fa";

/** Short summary of today's missions, linking to /missions. */
export function MissionsCard() {
  const [data, setData] = React.useState<MissionBoard | null>(null);

  React.useEffect(() => {
    let live = true;
    getMissions()
      .then((b) => live && setData(b))
      .catch(() => live && setData(null));
    return () => {
      live = false;
    };
  }, []);

  if (!data) return null;
  const all = [...data.daily, ...data.weekly, data.chest];
  const ready = all.filter((m) => m.ready).length;
  const dailyDone = data.daily.filter((m) => m.claimed).length;

  return (
    <Link href="/missions" className="block">
      <Card className={`flex items-center gap-3 p-4 ${ready > 0 ? "border-cash-coin/50 bg-cash-coin/5" : ""}`}>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
          <Target className="size-5" strokeWidth={1.5} />
        </span>
        <div className="flex-1">
          <p className="font-semibold">مأموریت‌ها</p>
          <p className="text-xs text-text-muted">
            {ready > 0
              ? `${num(ready)} تا جایزه آماده‌ست، بیا بگیرش!`
              : `امروز ${num(dailyDone)} از ${num(data.daily.length)} تا رو انجام دادی`}
          </p>
        </div>
        <ArrowRight className="size-4 text-text-muted" />
      </Card>
    </Link>
  );
}
