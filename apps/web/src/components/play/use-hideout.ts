"use client";

import * as React from "react";
import { toast } from "sonner";

import { ApiError, getHideout, upgradeBuilding } from "@/lib/api";
import type { BuildingKey, Hideout } from "@/lib/types";
import { buildingName, clockFa, safehouseText } from "@/lib/fa";
import { feedback } from "@/lib/feedback";
import { useShell } from "./shell-data";

/**
 * The active hideout for safehouse screens: load, refetch when the running
 * construction ends, and start a build (one request at a time; the server
 * decides everything and returns the new hideout).
 */
export function useHideout() {
  const shell = useShell();
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [fetchedAt, setFetchedAt] = React.useState(0);
  /** server clock minus client clock, so countdowns follow server time */
  const [offset, setOffset] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const refetch = React.useCallback(async () => {
    setError(null);
    try {
      const h = await getHideout();
      const at = Date.now();
      setHideout(h);
      setFetchedAt(at);
      setOffset(Date.parse(h.serverTime) - at);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : safehouseText.loadFailed);
    }
  }, []);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  const finishesAt = hideout?.queue ? Date.parse(hideout.queue.finishesAt) : null;
  React.useEffect(() => {
    if (!finishesAt) return;
    const id = setTimeout(() => {
      refetch();
      shell.refresh();
    }, Math.max(1000, finishesAt - (Date.now() + offset) + 1500));
    return () => clearTimeout(id);
  }, [finishesAt, offset, refetch, shell]);

  const build = React.useCallback(
    async (slot: number, building?: BuildingKey): Promise<boolean> => {
      if (busy) return false;
      setBusy(true);
      try {
        const h = await upgradeBuilding(slot, building);
        setHideout(h);
        setFetchedAt(Date.now());
        shell.refresh();
        toast.success(safehouseText.started(buildingName[h.queue?.building ?? building ?? "headquarters"]), {
          description: h.queue?.finishesAt ? safehouseText.doneAt(clockFa(h.queue.finishesAt)) : undefined,
        });
        feedback("success");
        return true;
      } catch (e) {
        toast.error(e instanceof ApiError ? e.message : safehouseText.startFailed);
        return false;
      } finally {
        setBusy(false);
      }
    },
    [busy, shell]
  );

  return { hideout, fetchedAt, offset, error, busy, refetch, build };
}
