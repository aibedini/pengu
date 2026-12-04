import { Crosshair, Fish, Gem, Package, Snowflake, type LucideIcon } from "lucide-react";

import type { BuildingKey, GoodKey } from "@/lib/types";

/** Display names and icons for hideout goods, shared by the hideout and city pages. */
export const goodMeta: Record<GoodKey, { label: string; icon: LucideIcon }> = {
  fish: { label: "Fish", icon: Fish },
  ice: { label: "Ice", icon: Snowflake },
  pearls: { label: "Pearls", icon: Gem },
  contraband: { label: "Contraband", icon: Package },
  arms: { label: "Arms", icon: Crosshair },
};

export const buildingLabel: Record<BuildingKey, string> = {
  headquarters: "Headquarters",
  stash_house: "Stash house",
  fish_market: "Fish market",
  racket: "Racket",
};

/** Whole units, compact: 1250 -> 1.3k. */
export function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(Math.floor(n));
}

/** 3725 -> "1h 2m", 45 -> "45s". */
export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}
