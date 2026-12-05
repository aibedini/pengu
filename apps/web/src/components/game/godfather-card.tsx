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
      toast.success("The godfather remembers his friends");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not claim");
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
          <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Godfather · {g.night}</p>
          <p className="font-display text-sm font-semibold tracking-tight">{g.districtName} holds the city</p>
          <p className="text-xs text-text-muted">
            {g.eligible
              ? "You fought for it. Ask one favour before the next war."
              : "Only families who fought and won for that district get a favour."}
          </p>
        </div>
      </div>
      {g.eligible &&
        (g.claimed ? (
          <Badge variant="gold">Favour taken: {g.favors.find((f) => f.key === g.claimed)?.name}</Badge>
        ) : (
          <div className="flex flex-col gap-2">
            {g.favors.map((f) => (
              <div key={f.key} className="flex items-center gap-3">
                <p className="min-w-0 flex-1 text-xs text-text-muted">
                  <span className="font-semibold text-text-primary">{f.name}.</span> {f.description}
                </p>
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => claim(f.key)}>
                  Ask
                </Button>
              </div>
            ))}
          </div>
        ))}
    </Card>
  );
}
