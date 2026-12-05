"use client";

import * as React from "react";
import { Eye, Users } from "lucide-react";

import { getOpponent } from "@/lib/api";
import type { OpponentResponse } from "@/lib/types";
import { Card } from "@/components/ui/card";
import { cardName, districtName, finisherName, num, perkName, statName } from "@/lib/fa";

function hhmm(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return num(d.getHours()).padStart(2, "۰") + ":" + num(d.getMinutes()).padStart(2, "۰");
}

/** Tonight's opponent, shown from the planning hour until the fight. */
export function OpponentPanel() {
  const [data, setData] = React.useState<OpponentResponse | null>(null);

  React.useEffect(() => {
    let alive = true;
    getOpponent()
      .then((d) => alive && setData(d))
      .catch(() => alive && setData(null));
    return () => {
      alive = false;
    };
  }, []);

  if (!data) return null;

  if (data.status === "WAITING" || !data.opponent) {
    return (
      <Card className="flex items-center gap-3 p-4">
        <Eye className="size-4 text-text-muted" strokeWidth={1.5} />
        <p className="flex-1 text-sm text-text-muted">
          حریف امشبت ساعت {hhmm(data.pairsAt) || "۲۲:۰۰"} معلوم می‌شه. اون موقع می‌تونی ببینیش و نقشه‌ات رو باهاش جور کنی.
        </p>
      </Card>
    );
  }

  const o = data.opponent;
  return (
    <section aria-label="حریف امشب" className="flex flex-col gap-2">
      <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
        حریف امشب • تا {hhmm(data.locksAt) || "۲۳:۵۵"} می‌تونی نقشه‌ات رو عوض کنی
      </span>
      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-display text-lg font-semibold">{o.username}</p>
          <p className="text-xs text-text-muted">
            سطح {num(o.level)} • امتیاز {num(o.rating)}
            {o.district ? ` • ${districtName(o.district)}` : ""}
          </p>
        </div>
        <div className="grid grid-cols-4 gap-2 text-center">
          {(["power", "guard", "speed", "tactics"] as const).map((k) => (
            <div key={k} className="rounded-xl border border-border bg-surface-elevated p-2">
              <p className="text-[11px] text-text-muted">{statName[k]}</p>
              <p className="font-display text-base font-semibold tabular-nums">{num(o[k])}</p>
            </div>
          ))}
        </div>
        <p className="text-xs text-text-muted">
          جون {num(o.maxHp)} • ضربه‌ی آخر: {finisherName[o.finisher] ?? o.finisher}
        </p>
        <p className="text-xs text-text-muted">
          مهارت‌ها: {o.perks.length ? o.perks.map((p) => perkName[p] ?? p).join("، ") : "هیچی"}
        </p>
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium">کارت‌هایی که تو دعواهای اخیرش زده</p>
          {o.recentPlans.length === 0 ? (
            <p className="text-xs text-text-muted">هنوز دعوایی نداشته. باید حدس بزنی!</p>
          ) : (
            o.recentPlans.map((plan, i) => (
              <p key={i} className="text-xs text-text-muted">
                {plan.map((c) => cardName[c] ?? c).join(" ← ")}
              </p>
            ))
          )}
        </div>
      </Card>
      {data.team.length > 0 && (
        <Card className="flex flex-col gap-2 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <Users className="size-4" strokeWidth={1.5} /> بچه‌های محله‌ات امشب با کی‌ان
          </p>
          {data.team.map((t) => (
            <p key={t.username} className="text-xs text-text-muted">
              {t.username} با {t.opponentName}
              {t.opponentDistrict ? ` (${districtName(t.opponentDistrict)})` : ""}
            </p>
          ))}
        </Card>
      )}
    </section>
  );
}
