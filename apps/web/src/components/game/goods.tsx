import {
  BadgeDollarSign,
  Briefcase,
  Car,
  Dumbbell,
  Printer,
  Radio,
  Scale,
  Shield,
  Stethoscope,
  TowerControl,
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
import { buildingName, duration, goodName, short } from "@/lib/fa";

/** Display names and icons for hideout goods, shared by the hideout and city pages. */
export const goodMeta: Record<GoodKey, { label: string; icon: LucideIcon }> = {
  fish: { label: goodName.fish, icon: Fish },
  ice: { label: goodName.ice, icon: Snowflake },
  pearls: { label: goodName.pearls, icon: Gem },
  contraband: { label: goodName.contraband, icon: Package },
  arms: { label: goodName.arms, icon: Crosshair },
};

export const buildingLabel: Record<BuildingKey, string> = buildingName;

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
  gym: Dumbbell,
  garage: Car,
  armory: Crosshair,
  bunker: Shield,
  law_office: Scale,
  watchtower: TowerControl,
  pawn_shop: BadgeDollarSign,
  print_shop: Printer,
  radio_room: Radio,
  clinic: Stethoscope,
};

/** Whole units, short, Persian digits: 1250 -> ۱٫۳ هزار. */
export function compact(n: number): string {
  return short(n);
}

/** 3725 -> «۱ ساعت و ۲ دقیقه». */
export function formatDuration(totalSeconds: number): string {
  return duration(totalSeconds);
}
