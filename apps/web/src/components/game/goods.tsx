import {
  Briefcase,
  Calculator,
  Crosshair,
  Fish,
  Gem,
  Handshake,
  Landmark,
  Moon,
  Package,
  Refrigerator,
  Ship,
  Snowflake,
  Store,
  Users,
  Warehouse,
  Wine,
  type LucideIcon,
} from "lucide-react";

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
  speakeasy: "Speakeasy",
  union_hall: "Union hall",
  fixer_office: "Fixer's office",
  smuggler_dock: "Smuggler's dock",
  night_crew: "Night crew",
  cold_storage: "Cold storage",
  counting_room: "Counting room",
};

export const buildingIcon: Record<BuildingKey, LucideIcon> = {
  headquarters: Landmark,
  stash_house: Warehouse,
  fish_market: Store,
  racket: Briefcase,
  speakeasy: Wine,
  union_hall: Users,
  fixer_office: Handshake,
  smuggler_dock: Ship,
  night_crew: Moon,
  cold_storage: Refrigerator,
  counting_room: Calculator,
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
