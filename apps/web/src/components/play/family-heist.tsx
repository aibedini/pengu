"use client";

import * as React from "react";
import { Siren } from "lucide-react";
import { toast } from "sonner";

import { ApiError, cancelHeist, getHeist, joinHeist, leaveHeist, planHeist, startHeist } from "@/lib/api";
import type { HeistResponse, HeistRole } from "@/lib/types";
import { dateTimeFa, goodsList, heistText as t, num, timeLeft } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useShell } from "@/components/play/shell-data";

const ROLES: HeistRole[] = ["DRIVER", "MUSCLE", "LOOKOUT"];
const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

/** The family's heist tab: plan one, take a role, start it, see how it went. */
export function FamilyHeist() {
  const shell = useShell();
  const [data, setData] = React.useState<HeistResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getHeist().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  const act = async (fn: () => Promise<unknown>, ok?: (r: unknown) => string) => {
    setBusy(true);
    try {
      const r = await fn();
      if (ok) toast.success(ok(r));
      shell.refresh();
      await load();
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  if (error && !data) return <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{error}</p>;
  if (!data) return <div className="h-60 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  const h = data.heist;
  const active = h && (h.status === "PLANNING" || h.status === "RUNNING") ? h : null;
  const kind = active ? data.kinds.find((k) => k.key === active.kind) : null;
  const mine = active?.crew.find((c) => c.me);
  const cool = data.nextStartAt ? timeLeft(data.nextStartAt) : null;
  const full = !!(active && kind && ROLES.every((r) => active.crew.filter((c) => c.role === r).length >= (kind.seats[r] ?? 0)));

  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-text-muted">{t.intro}</p>

      {h && h.status === "DONE" && (
        <p className={cn("rounded-xl border p-3 text-sm", h.success ? "border-success/40 bg-success/10" : "border-combat/40 bg-combat/10")} role="status">
          {t.kinds[h.kind]?.name}: {h.success ? t.won(h.loot?.each.fish ?? 0) : t.lost}
        </p>
      )}

      {active && kind ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-gold/40 bg-surface p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-bold">{t.kinds[kind.key]?.name}</p>
              <p className="text-xs text-text-muted">{t.kinds[kind.key]?.about}</p>
            </div>
            <span className="shrink-0 rounded-full bg-gold/15 px-2 py-1 text-xs text-gold">{t.chance(active.chance)}</span>
          </div>
          <p className="text-xs">
            {goodsList({ fish: kind.fish, ...kind.goods })} • {t.hours(kind.hours)}
          </p>
          {active.status === "RUNNING" ? (
            <p className="flex items-center gap-2 text-sm text-gold">
              <Siren className="size-4" aria-hidden /> {t.running(timeLeft(active.endsAt) ?? "…")}
            </p>
          ) : (
            <p className="text-xs text-text-muted">{t.planning}</p>
          )}
          <ul className="flex flex-col gap-2">
            {ROLES.map((role) => {
              const taken = active.crew.filter((c) => c.role === role);
              const all = kind.seats[role] ?? 0;
              return (
                <li key={role} className="rounded-xl border border-border bg-background/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {t.roles[role]} <span className="text-xs text-text-muted">{t.seats(taken.length, all)}</span>
                      </p>
                      <p className="text-xs text-text-muted">
                        {t.roleHelp[role]} • {t.myPower(data.myPower[role])}
                      </p>
                    </div>
                    {active.status === "PLANNING" && mine?.role !== role && taken.length < all && (
                      <Button size="sm" variant="gold" className="min-h-11 shrink-0" disabled={busy} onClick={() => act(() => joinHeist(role), () => t.joined)}>
                        {t.take}
                      </Button>
                    )}
                  </div>
                  <p className="mt-1 text-xs">
                    {taken.length > 0
                      ? taken.map((c, i) => (
                          <React.Fragment key={c.username}>
                            {i > 0 && "، "}
                            <bdi className={c.me ? "font-bold text-gold" : undefined}>{c.username}</bdi>
                          </React.Fragment>
                        ))
                      : t.empty}
                  </p>
                </li>
              );
            })}
          </ul>
          {active.status === "PLANNING" && (
            <div className="flex flex-wrap gap-2">
              {mine && (
                <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => act(leaveHeist)}>
                  {t.leave}
                </Button>
              )}
              {data.officer && (
                <>
                  <Button
                    variant="gold"
                    className="min-h-11 flex-1"
                    disabled={busy || cool !== null || !full}
                    onClick={() => act(startHeist, (r) => t.started((r as { chance: number }).chance))}
                  >
                    {t.start}
                  </Button>
                  <Button variant="ghost" className="min-h-11 text-danger" disabled={busy} onClick={() => act(cancelHeist)}>
                    {t.cancel}
                  </Button>
                </>
              )}
            </div>
          )}
          {cool && active.status === "PLANNING" && <p className="text-xs text-text-muted">{t.nextAt(dateTimeFa(data.nextStartAt!))}</p>}
        </section>
      ) : data.officer ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{t.pick}</h3>
          {cool && <p className="text-xs text-text-muted">{t.nextAt(dateTimeFa(data.nextStartAt!))}</p>}
          <ul className="flex flex-col gap-2">
            {data.kinds.map((k) => (
              <li key={k.key} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t.kinds[k.key]?.name}</p>
                  <p className="text-xs text-text-muted">{t.kinds[k.key]?.about}</p>
                  <p className="text-xs">
                    {goodsList({ fish: k.fish, ...k.goods })} • {t.hours(k.hours)} •{" "}
                    {ROLES.map((r) => `${t.roles[r]} ${num(k.seats[r])}`).join("، ")}
                  </p>
                </div>
                <Button size="sm" variant="gold" className="min-h-11 shrink-0" disabled={busy} onClick={() => act(() => planHeist(k.key), () => t.planned)}>
                  {t.plan}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="rounded-xl border border-border bg-surface p-3 text-sm text-text-muted">{t.planOnlyOfficer}</p>
      )}
    </div>
  );
}
