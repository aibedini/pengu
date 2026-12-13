"use client";

import * as React from "react";
import { Check, Lock } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getCosmetics, putStyle } from "@/lib/api";
import type { Cosmetic, CosmeticsResponse } from "@/lib/types";
import { styleText as t } from "@/lib/fa";
import { frameClass, nameClass } from "@/lib/style";
import { cn } from "@/lib/utils";
import { ErrorState } from "@/components/game/error-state";
import { Art } from "@/components/play/art";
import { BackHeader } from "@/components/play/back-header";
import { useShell } from "@/components/play/shell-data";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : t.failed);

function Option({ c, active, onPick, busy, name }: { c: Cosmetic | null; active: boolean; onPick: () => void; busy: boolean; name: string }) {
  return (
    <li>
      <button
        type="button"
        disabled={busy || (c !== null && !c.owned)}
        aria-pressed={active}
        onClick={onPick}
        className={cn(
          "flex min-h-11 w-full items-center gap-3 rounded-xl border p-3 text-start text-sm disabled:opacity-60",
          active ? "border-gold bg-gold/10" : "border-border bg-surface"
        )}
      >
        {c?.kind === "COLOR" ? (
          <span className={cn("w-24 shrink-0 truncate text-center font-bold", nameClass(c.key))} dir="ltr">{name}</span>
        ) : (
          <span className={cn("flex size-12 shrink-0 items-center justify-center rounded-full bg-surface-elevated", frameClass(c?.key))}>
            <Art src="characters/associate" size={40} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">{c ? t.names[c.key] ?? c.key : t.none}</span>
          {c && !c.owned && <span className="block text-xs text-text-muted">{t.locked[c.source]}</span>}
        </span>
        {active ? <Check className="size-4 text-gold" aria-label={t.wearing} /> : c && !c.owned ? <Lock className="size-4 text-text-muted" aria-hidden /> : null}
      </button>
    </li>
  );
}

export default function StylePage() {
  const shell = useShell();
  const [data, setData] = React.useState<CosmeticsResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const load = React.useCallback(() => getCosmetics().then(setData, (e) => setError(msg(e))), []);
  React.useEffect(() => {
    void load();
  }, [load]);

  if (error && !data) {
    return (
      <div className="flex flex-1 flex-col justify-center px-4 py-10">
        <ErrorState message={error} onRetry={() => { setError(null); void load(); }} />
      </div>
    );
  }
  if (!data) return <div className="m-4 h-80 animate-pulse rounded-2xl bg-surface" aria-busy="true" />;

  const name = shell.me?.user.username ?? "پنگو";
  const frame = data.style.frame ?? "";
  const color = data.style.nameColor ?? "";
  const wear = async (f: string, c: string) => {
    setBusy(true);
    try {
      const style = await putStyle(f, c);
      setData({ ...data, style });
      toast.success(t.saved);
    } catch (e) {
      toast.error(msg(e));
    } finally {
      setBusy(false);
    }
  };

  const frames = data.cosmetics.filter((c) => c.kind === "FRAME");
  const colors = data.cosmetics.filter((c) => c.kind === "COLOR");

  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      <BackHeader href="/play/more" back={t.title} title={t.title} sub={t.sub} />
      <section className="flex flex-col items-center gap-2 rounded-2xl border border-border bg-surface p-4">
        <span className={cn("flex size-24 items-center justify-center rounded-full bg-surface-elevated", frameClass(frame))}>
          <Art src="characters/associate" size={84} />
        </span>
        <p className={cn("text-lg font-bold", nameClass(color))}><bdi>{shell.me?.user.username}</bdi></p>
      </section>
      <section aria-label={t.frames} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t.frames}</h2>
        <ul className="flex flex-col gap-2">
          <Option c={null} active={frame === ""} onPick={() => wear("", color)} busy={busy} name={name} />
          {frames.map((c) => (
            <Option key={c.key} c={c} active={frame === c.key} onPick={() => wear(c.key, color)} busy={busy} name={name} />
          ))}
        </ul>
      </section>
      <section aria-label={t.colors} className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">{t.colors}</h2>
        <ul className="flex flex-col gap-2">
          <li>
            <button
              type="button"
              disabled={busy}
              aria-pressed={color === ""}
              onClick={() => wear(frame, "")}
              className={cn("flex min-h-11 w-full items-center gap-3 rounded-xl border p-3 text-start text-sm", color === "" ? "border-gold bg-gold/10" : "border-border bg-surface")}
            >
              <span className="w-24 shrink-0 truncate text-center font-bold" dir="ltr">{name}</span>
              <span className="flex-1 font-semibold">{t.none}</span>
              {color === "" && <Check className="size-4 text-gold" aria-label={t.wearing} />}
            </button>
          </li>
          {colors.map((c) => (
            <Option key={c.key} c={c} active={color === c.key} onPick={() => wear(frame, c.key)} busy={busy} name={name} />
          ))}
        </ul>
      </section>
    </div>
  );
}
