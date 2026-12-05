"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Home, Lock, Plus, Truck, Warehouse, X } from "lucide-react";
import { toast } from "sonner";

import { ApiError, foundHideout, getHideout, getHideouts, getTurf, selectHideout, transferGoods } from "@/lib/api";
import type { DistrictStanding, Expansion, GoodKey, Hideout } from "@/lib/types";
import { branchText as t, districtName, goodName, hideoutName, num, techName } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { CostLine } from "@/components/play/cost-line";
import { goodArt } from "@/components/play/hud";
import { useShell } from "@/components/play/shell-data";
import { Stepper } from "@/components/play/stepper";

const GOODS: GoodKey[] = ["fish", "ice", "pearls", "contraband", "arms"];
const districtArt: Record<string, string> = {
  ice: "districts/old_quarter",
  pearls: "districts/pearl_row",
  contraband: "districts/dockside",
  arms: "districts/iron_yard",
};

/** Handoff page 12: your hideouts, switching, moving goods, and founding a second one. */
export default function HideoutsPage() {
  const shell = useShell();
  const [exp, setExp] = React.useState<Expansion | null>(null);
  const [active, setActive] = React.useState<Hideout | null>(null);
  const [districts, setDistricts] = React.useState<DistrictStanding[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [pick, setPick] = React.useState<number | null>(null);
  const [name, setName] = React.useState("");
  const [confirm, setConfirm] = React.useState(false);
  const [good, setGood] = React.useState<GoodKey>("fish");
  const [amount, setAmount] = React.useState(100);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const [e, h, tf] = await Promise.all([getHideouts(), getHideout(), getTurf()]);
      setExp(e);
      setActive(h);
      setDistricts(tf.districts);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    }
  }, []);
  React.useEffect(() => {
    const f = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(f);
  }, [load]);

  async function run(action: () => Promise<unknown>, ok: string) {
    if (pending) return false;
    setPending(true);
    try {
      await action();
      toast.success(ok);
      shell.refresh();
      await load();
      return true;
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.failed);
      return false;
    } finally {
      setPending(false);
    }
  }

  if (error && !exp) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  }
  if (!exp || !active) return <div className="m-4 h-96 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  const owned = new Set(exp.hideouts.map((h) => h.districtId));
  const home = exp.hideouts.find((h) => h.isHome);
  const others = exp.hideouts.filter((h) => !h.active);
  const racket = active.district.racket;
  const cost = Object.fromEntries(Object.entries(exp.cost).map(([k, v]) => [k === "racket" ? racket : k, v]));
  const stock = (k: GoodKey) => active.goods.find((g) => g.key === k)?.amount ?? 0;
  const hqOk = (home?.headquarters ?? 0) >= exp.minHeadquarters;
  const techOk = !!active.techs.find((x) => x.key === exp.tech)?.researched;
  const costOk = Object.entries(cost).every(([k, v]) => stock(k as GoodKey) >= v);
  const have = stock(good);
  const fee = Math.ceil((amount * exp.transferFeePct) / 100);
  const chosen = districts.find((d) => d.id === pick);

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play" back="برگشت به مخفیگاه" title={t.title} sub={t.sub(exp.hideouts.length, exp.max)} />

      <ul className="flex flex-col gap-2">
        {exp.hideouts.map((h) => (
          <li
            key={h.id}
            className={cn("flex items-center gap-3 rounded-2xl border bg-surface p-3", h.active ? "border-ice/50" : "border-border")}
          >
            <Art src={districtArt[h.racket]} size={64} className="h-auto w-16" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-sm font-semibold">
                {h.isHome ? <Home className="size-4 text-gold" aria-label={t.home} /> : <Warehouse className="size-4" aria-hidden />}
                {hideoutName(h.name)}
              </p>
              <p className="truncate text-xs text-text-muted">
                {districtName(h.districtName)} · {goodName[h.racket]} · {t.hqLine(h.headquarters)}
              </p>
            </div>
            {h.active ? (
              <span className="flex items-center gap-1 rounded-full bg-ice/15 px-2 py-1 text-[11px] font-semibold text-ice">
                <Check className="size-3" aria-hidden /> {t.active}
              </span>
            ) : (
              <Button
                variant="secondary"
                className="min-h-11"
                disabled={pending}
                onClick={() => run(() => selectHideout(h.id), t.went(hideoutName(h.name)))}
              >
                {t.goThere}
              </Button>
            )}
          </li>
        ))}
      </ul>

      {others.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Truck className="size-4 text-ice" aria-hidden /> {t.send}{" "}
            <span className="text-xs font-normal text-text-muted">{t.sendFrom(hideoutName(active.name))}</span>
          </h2>
          <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={t.send}>
            {GOODS.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={good === g}
                onClick={() => setGood(g)}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center rounded-lg border text-[10px]",
                  good === g ? "border-ice bg-ice/10" : "border-border"
                )}
              >
                <Art src={goodArt[g]} size={20} />
                {goodName[g]}
              </button>
            ))}
          </div>
          <Stepper id="send-n" label={t.send} value={amount} min={0} max={have} onChange={setAmount} />
          <p className="text-xs text-text-muted">{t.sendNote(num(have), exp.transferFeePct, num(Math.max(0, amount - fee)))}</p>
          {others.map((h) => (
            <Button
              key={h.id}
              variant="gold"
              className="min-h-11"
              disabled={pending || amount < 1 || amount > have}
              onClick={() => run(() => transferGoods(h.id, { [good]: amount }), t.sent(hideoutName(h.name)))}
            >
              <Truck aria-hidden /> {t.sendTo(hideoutName(h.name))}
            </Button>
          ))}
        </section>
      )}

      {exp.hideouts.length >= exp.max ? (
        <p className="text-xs text-text-muted">{t.full}</p>
      ) : (
        <section className="flex flex-col gap-3 rounded-2xl border border-gold/40 bg-surface p-4">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Plus className="size-4 text-gold" aria-hidden /> {t.newTitle}
          </h2>
          <p className="text-xs text-text-muted">{t.newAbout}</p>
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold">{t.needs}</span>
            <Req ok={hqOk} text={t.needHq(exp.minHeadquarters)} />
            <Req ok={techOk} text={t.needTech(techName(exp.tech))} />
            <span className="mt-1 text-xs text-text-muted">{t.needCost}</span>
            <CostLine cost={cost} stock={stock} />
          </div>
          {!techOk && (
            <Button asChild variant="secondary" className="min-h-11">
              <Link href="/play/research">{t.toResearch}</Link>
            </Button>
          )}
          <span className="text-xs font-semibold">{t.pickDistrict}</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={t.pickDistrict}>
            {districts.map((d) => {
              const taken = owned.has(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  role="radio"
                  aria-checked={pick === d.id}
                  disabled={taken || !exp.canFound}
                  onClick={() => setPick(d.id)}
                  className={cn(
                    "flex min-h-16 flex-col items-center gap-1 rounded-xl border p-2 text-xs disabled:opacity-50",
                    pick === d.id ? "border-gold bg-gold/10" : "border-border"
                  )}
                >
                  <Art src={districtArt[d.racket]} size={64} className="h-auto w-16" />
                  <span className="font-semibold">{districtName(d.name)}</span>
                  <span className="text-text-muted">{taken ? t.taken : goodName[d.racket]}</span>
                </button>
              );
            })}
          </div>
          <label htmlFor="hn" className="text-xs text-text-muted">
            {t.nameLabel}
          </label>
          <Input id="hn" maxLength={24} value={name} onChange={(e) => setName(e.target.value)} disabled={!exp.canFound} />
          <Button
            variant="gold"
            size="lg"
            disabled={!exp.canFound || pick === null || !costOk || pending}
            onClick={() => setConfirm(true)}
          >
            {exp.canFound ? t.found : <><Lock aria-hidden /> {t.found}</>}
          </Button>
        </section>
      )}

      <Dialog open={confirm} onOpenChange={setConfirm}>
        <DialogContent className="theme-noir">
          <DialogHeader>
            <DialogTitle>{t.confirmTitle(chosen ? districtName(chosen.name) : "")}</DialogTitle>
            <DialogDescription>{t.confirmBody}</DialogDescription>
          </DialogHeader>
          <CostLine cost={cost} stock={stock} />
          <DialogFooter>
            <DialogClose asChild>
              <Button variant="ghost" className="min-h-11">
                {t.no}
              </Button>
            </DialogClose>
            <Button
              variant="gold"
              className="min-h-11"
              disabled={pending || pick === null}
              onClick={async () => {
                if (pick !== null && (await run(() => foundHideout(pick, name), t.founded))) setConfirm(false);
              }}
            >
              {pending ? "…" : t.yes}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Req({ ok, text }: { ok: boolean; text: string }) {
  return (
    <span className={cn("flex items-center gap-1.5 text-xs", ok ? "text-success" : "text-danger")}>
      {ok ? <Check className="size-3.5" aria-hidden /> : <X className="size-3.5" aria-hidden />} {text}
    </span>
  );
}
