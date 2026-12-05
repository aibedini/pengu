"use client";

import * as React from "react";
import { FlaskConical } from "lucide-react";

import { ApiError, getFightAnalysis } from "@/lib/api";
import type { FightAnalysis } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cardName, num } from "@/lib/fa";

const phaseWord = ["", "اول", "دوم", "آخر"];

function pct(x: number) {
  return `${num(Math.round(x * 100))}٪`;
}

/** "What if" analysis: the server re-runs the fight with each one-card change. */
export function FightAnalysisCard({ fightId }: { fightId: string }) {
  const [data, setData] = React.useState<FightAnalysis | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [failed, setFailed] = React.useState<string | null>(null);

  async function load() {
    setBusy(true);
    setFailed(null);
    try {
      setData(await getFightAnalysis(fightId));
    } catch (err) {
      setFailed(err instanceof ApiError && err.status === 409 ? "این دعوا با قوانین قدیمی بوده و تحلیل نداره." : "الان نشد. یه کم بعد دوباره بزن.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="flex items-center gap-2">
        <FlaskConical className="size-4 text-ice" strokeWidth={1.5} />
        <p className="text-sm font-semibold">اگه یه کارت دیگه زده بودی چی؟</p>
      </div>
      {!data && (
        <>
          <p className="text-xs text-text-muted">این دعوا رو با هر کارت دیگه چند صد بار دوباره می‌زنیم تا ببینی کجا می‌شد بهتر بازی کرد.</p>
          <Button size="sm" variant="secondary" disabled={busy} onClick={load}>
            {busy ? "داره حساب می‌کنه…" : "تحلیلش کن"}
          </Button>
          {failed && <p className="text-xs text-combat">{failed}</p>}
        </>
      )}
      {data && (
        <>
          <p className="text-sm">با همین نقشه از هر ۱۰۰ بار حدوداً {num(Math.round(data.baseline * 100))} بار می‌بردی.</p>
          {data.best ? (
            <p className="text-sm font-semibold text-success">
              اگه تو مرحله‌ی {phaseWord[data.best.phase]} {cardName[data.best.card]} زده بودی، {pct(data.best.winRate)} می‌بردی.
            </p>
          ) : (
            <p className="text-sm text-success">نقشه‌ات خوب بود. هیچ کارت دیگه‌ای نتیجه رو بهتر نمی‌کرد.</p>
          )}
          <div className="flex flex-col gap-1">
            {data.whatIfs.map((w) => (
              <p key={`${w.phase}-${w.card}`} className="flex justify-between text-xs text-text-muted tabular-nums">
                <span>
                  مرحله‌ی {phaseWord[w.phase]}: {cardName[w.card]}
                </span>
                <span className={w.delta > 0 ? "text-success" : w.delta < 0 ? "text-combat" : ""}>{pct(w.winRate)}</span>
              </p>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}
