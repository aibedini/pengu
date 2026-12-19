import * as React from "react";

import type { BuildingKey, BuildingRequirement, GoodKey, Hideout, HideoutOption } from "@/lib/types";
import { buildingName, num, techName as faTechName } from "@/lib/fa";

/** Lots in a hideout; lot 0 is always the headquarters. Matches hideout.MaxSlot. */
export const SLOTS = 22;

/** Art file per building (public/play/buildings). */
export const buildingArt: Record<BuildingKey, string> = {
  headquarters: "buildings/headquarters",
  stash_house: "buildings/stash_house",
  fish_market: "buildings/fish_market",
  racket: "buildings/racket",
  speakeasy: "buildings/speakeasy",
  union_hall: "buildings/union_hall",
  fixer_office: "buildings/fixers_office",
  smuggler_dock: "buildings/smugglers_dock",
  night_crew: "buildings/night_crew",
  cold_storage: "buildings/cold_storage",
  counting_room: "buildings/counting_room",
  // Stand-in art until the new buildings are drawn.
  gym: "buildings/union_hall",
  garage: "buildings/district_workshop",
  armory: "buildings/racket",
  bunker: "buildings/stash_house",
  law_office: "buildings/fixers_office",
  watchtower: "buildings/night_crew",
  pawn_shop: "buildings/fish_market",
  print_shop: "buildings/counting_room",
  radio_room: "buildings/speakeasy",
  clinic: "buildings/cold_storage",
};

/** Ticking client clock (ms). */
export function useNow(intervalMs = 1000) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

export function costEntries(cost: Record<string, number>): [GoodKey, number][] {
  return Object.entries(cost) as [GoodKey, number][];
}

export function requirementText(r: BuildingRequirement) {
  return `${buildingName[r.building]} سطح ${num(r.level)}`;
}

/**
 * Everything a safehouse screen needs to decide what a lot can do, from one
 * server snapshot. Stock grows on the client clock between fetches, capped at
 * the store size, exactly like the server's accrual.
 */
export function safehouseModel(h: Hideout, fetchedAt: number, now: number, busy: boolean) {
  const elapsedH = Math.max(0, (now - fetchedAt) / 3_600_000);
  const stock = (key: GoodKey) => {
    const g = h.goods.find((x) => x.key === key);
    if (!g) return 0;
    if (g.amount >= h.capacity) return g.amount;
    return Math.min(h.capacity, g.amount + g.perHour * elapsedH);
  };
  const bySlot = new Map(h.options.filter((o) => o.slot !== null).map((o) => [o.slot as number, o]));
  const unbuilt = h.options.filter((o) => o.level === 0);
  const queue = h.queue;
  const affordable = (o: HideoutOption) => !!o.next && costEntries(o.next.cost).every(([k, v]) => stock(k) >= v);
  const isLocked = (o: HideoutOption) => o.needsTech || o.missing.length > 0;
  const canBuild = (o: HideoutOption) =>
    !queue && !busy && !!o.next && !o.needsHeadquarters && !isLocked(o) && affordable(o);
  const techName = (key: string) => faTechName(key, h.techs.find((t) => t.key === key)?.name ?? key);
  /** Why the next level cannot start, or null when only stock or the queue matter. */
  const blocker = (o: HideoutOption): string | null => {
    if (!o.next) return "به آخرین سطح رسیده";
    if (o.needsTech && o.tech) return `اول ترفند «${techName(o.tech)}» رو یاد بگیر`;
    if (o.missing.length > 0) return `اول اینا رو لازم داری: ${o.missing.map(requirementText).join("، ")}`;
    if (o.needsHeadquarters) return `اول ساختمان اصلی رو برسون به سطح ${num(o.next.level)}`;
    return null;
  };
  /** Button label for the main action on a built lot. */
  const actionLabel = (o: HideoutOption, slot: number) => {
    if (queue?.slot === slot) return "داره ساخته می‌شه";
    if (queue) return "بنّاها سر یه کار دیگه‌ن";
    if (!affordable(o)) return "جنس کافی نداری";
    return o.next ? `ببرش سطح ${num(o.next.level)}` : "به آخرین سطح رسیده";
  };
  const hq = bySlot.get(0);
  return { stock, bySlot, unbuilt, queue, affordable, isLocked, canBuild, techName, blocker, actionLabel, hq };
}
