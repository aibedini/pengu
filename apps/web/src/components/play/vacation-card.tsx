"use client";

import * as React from "react";
import { Palmtree } from "lucide-react";
import { toast } from "sonner";

import { ApiError, endVacation, getVacation, startVacation } from "@/lib/api";
import type { VacationState } from "@/lib/types";
import { num, timeLeft, vacationText as t } from "@/lib/fa";
import { Button } from "@/components/ui/button";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

/** Vacation mode: shields the hideouts, skips the night fights, keeps the streak. */
export function VacationCard() {
  const [v, setV] = React.useState<VacationState | null>(null);
  const [days, setDays] = React.useState(3);
  const [busy, setBusy] = React.useState(false);
  const [confirm, setConfirm] = React.useState(false);

  React.useEffect(() => {
    getVacation().then(setV, () => setV(null));
  }, []);

  const run = async (fn: () => Promise<VacationState>, ok: string) => {
    setBusy(true);
    try {
      setV(await fn());
      toast.success(ok);
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
      setConfirm(false);
    }
  };

  if (!v) return null;
  const wait = v.nextAllowedAt ? timeLeft(v.nextAllowedAt) : null;

  return (
    <section aria-labelledby="vac-h" className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
      <h2 id="vac-h" className="flex items-center gap-2 text-sm font-bold">
        <Palmtree className="size-5 text-success" aria-hidden /> {t.title}
      </h2>
      <ul className="list-disc ps-5 text-xs text-text-muted">
        {t.points.map((p) => (
          <li key={p}>{p}</li>
        ))}
      </ul>
      {v.active ? (
        <>
          <p className="text-sm font-semibold text-success" role="status">
            {t.on(timeLeft(v.endsAt) ?? "")}
          </p>
          <Button variant="secondary" className="min-h-11" disabled={busy} onClick={() => run(endVacation, t.ended)}>
            {t.end}
          </Button>
        </>
      ) : wait ? (
        <p className="text-xs text-text-muted">{t.wait(wait)}</p>
      ) : (
        <>
          <label className="flex items-center gap-3 text-sm">
            <span className="shrink-0">{t.howLong}</span>
            <input
              type="range"
              min={v.minDays}
              max={v.maxDays}
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="min-h-11 flex-1 accent-[var(--color-gold)]"
              aria-valuetext={t.days(days)}
            />
            <bdi className="w-14 shrink-0 text-end font-bold tabular-nums">{t.days(days)}</bdi>
          </label>
          {confirm ? (
            <Button variant="gold" className="min-h-11" disabled={busy} onClick={() => run(() => startVacation(days), t.started)}>
              {t.confirm(days)}
            </Button>
          ) : (
            <Button variant="secondary" className="min-h-11" onClick={() => setConfirm(true)}>
              {t.start}
            </Button>
          )}
          <p className="text-[11px] text-text-muted">{t.note(num(7))}</p>
        </>
      )}
    </section>
  );
}
