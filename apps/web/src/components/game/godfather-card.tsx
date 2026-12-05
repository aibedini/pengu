"use client";

import * as React from "react";
import { Crown } from "lucide-react";
import { toast } from "sonner";

import { ApiError, claimFavor, getGodfather } from "@/lib/api";
import type { FavorKey, Godfather } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { dateFa, districtName, favorText } from "@/lib/fa";

/** Favours for the fighters of the district that holds the city. */
export function GodfatherCard({ className }: { className?: string }) {
  const [g, setG] = React.useState<Godfather | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    getGodfather()
      .then((v) => live && setG(v))
      .catch(() => live && setG(null));
    return () => {
      live = false;
    };
  }, []);

  async function claim(key: FavorKey) {
    setBusy(true);
    try {
      setG(await claimFavor(key));
      toast.success("پدرخوانده رفیقاش رو یادش نمی‌ره");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "نشد بگیری. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  if (!g || !g.night) return null;

  return (
    <Card className={cn("flex flex-col gap-3 border-cash-coin/30 p-4", className)}>
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
          <Crown className="size-5 text-cash-coin" strokeWidth={1.5} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-medium tracking-[0.16em] text-text-muted">پدرخوانده • {g.night ? dateFa(g.night) : ""}</p>
          <p className="font-display text-sm font-semibold tracking-tight">شهر دست {districtName(g.districtName ?? "")}ه</p>
          <p className="text-xs text-text-muted">
            {g.eligible
              ? "تو هم براش جنگیدی. قبل از جنگ بعدی یه لطف ازش بخواه."
              : "فقط خانواده‌هایی که برای اون محله جنگیدن و بردن، یه لطف می‌گیرن."}
          </p>
        </div>
      </div>
      {g.eligible &&
        (g.claimed ? (
          <Badge variant="gold">لطفی که گرفتی: {(() => { const f = g.favors.find((x) => x.key === g.claimed); return f ? favorText(f).name : ""; })()}</Badge>
        ) : (
          <div className="flex flex-col gap-2">
            {g.favors.map((f) => (
              <div key={f.key} className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-xs text-text-muted">
                  <span className="font-semibold text-text-primary">{favorText(f).name}.</span> {favorText(f).about}
                </p>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => claim(f.key)}>
                  همینو می‌خوام
                </Button>
              </div>
            ))}
          </div>
        ))}
    </Card>
  );
}
