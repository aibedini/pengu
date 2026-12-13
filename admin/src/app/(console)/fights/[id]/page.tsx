"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Info } from "lucide-react";
import { getFight } from "@/lib/mock/api-ext";
import type { EquippedItem, FightDetail } from "@/lib/types-ext";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{children}</div>
    </div>
  );
}

function HpBar({ hp, tone }: { hp: number; tone: "red" | "emerald" }) {
  const pct = Math.max(0, Math.min(100, hp));
  return (
    <div className="h-1.5 w-full rounded bg-muted">
      <div
        className={`h-1.5 rounded ${tone === "emerald" ? "bg-emerald-500" : "bg-red-500"}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function Loadout({ items }: { items: EquippedItem[] }) {
  if (!items.length) return <span className="text-xs text-muted-foreground">تجهیزاتی ندارد</span>;
  return (
    <ul className="space-y-1.5">
      {items.map((item) => (
        <li key={item.itemCode} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-12 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            {item.slot}
          </span>
          <span className="font-medium">{item.name}</span>
          <StatusBadge value={item.rarity} />
        </li>
      ))}
    </ul>
  );
}

function PlayerPanel({
  side,
  username,
  userId,
  ratingBefore,
  combatRating,
  level,
  loadout,
  dailyBonus,
  isWinner,
}: {
  side: "A" | "B";
  username: string;
  userId: string;
  ratingBefore: number;
  combatRating: number;
  level: number;
  loadout: EquippedItem[];
  dailyBonus: number;
  isWinner: boolean;
}) {
  return (
    <Card className={isWinner ? "border-emerald-500/40" : undefined}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-mono text-[10px] tracking-wide text-muted-foreground">PLAYER {side}</span>
          <span>{username}</span>
          {isWinner && <StatusBadge value="WIN" />}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="شناسه‌ی بازیکن">{userId}</Field>
          <Field label="رتبه‌ی قبل">{ratingBefore}</Field>
          <Field label="قدرت مبارزه">{combatRating}</Field>
          <Field label="سطح">{level}</Field>
          <Field label="جایزه‌ی آمادگی روزانه">{dailyBonus} pts</Field>
        </div>
        <div>
          <div className="mb-1.5 text-[11px] uppercase tracking-wider text-muted-foreground">تجهیزات</div>
          <Loadout items={loadout} />
        </div>
      </CardContent>
    </Card>
  );
}

function ReplayViewer({ fight }: { fight: FightDetail }) {
  return (
    <Card className="mt-4">
      <CardHeader>
        <CardTitle className="text-sm">بازپخش</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-xs text-muted-foreground">
          بازپخش از روی داده‌ی سرور ساخته می‌شود، نه از دستگاه بازیکن.
        </p>
        <div className="mb-3 grid grid-cols-[3rem_1fr_1fr] items-center gap-3 text-[11px] uppercase tracking-wider text-muted-foreground">
          <span />
          <span>{fight.playerA.username}</span>
          <span>{fight.playerB.username}</span>
        </div>
        <ol className="space-y-3">
          {fight.replayEvents.map((ev) => (
            <li key={ev.seq} className="grid grid-cols-[3rem_1fr] gap-3">
              <span className="pt-0.5 font-mono text-xs text-muted-foreground">#{ev.seq}</span>
              <div className="space-y-2 rounded-md border px-3 py-2">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge value={ev.actor === "SYSTEM" ? "SYSTEM" : `PLAYER ${ev.actor}`} />
                  <StatusBadge value={ev.kind} />
                </div>
                <p className="text-sm">{ev.description}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="flex items-center gap-2">
                    <HpBar hp={ev.hpA} tone="emerald" />
                    <span className="w-8 font-mono text-xs tabular-nums text-emerald-400">{ev.hpA}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <HpBar hp={ev.hpB} tone="red" />
                    <span className="w-8 font-mono text-xs tabular-nums text-red-400">{ev.hpB}</span>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  );
}

function FightDetailView() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [fight, setFight] = useState<FightDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setFight(await getFight(params.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "مبارزه بار نشد");
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return <div className="p-6 text-sm text-red-400">{error}</div>;
  }

  if (!fight) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-48" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  const winnerIsA = fight.winnerId === fight.playerA.id;
  const winnerIsB = fight.winnerId === fight.playerB.id;
  const winnerName = fight.winnerId
    ? winnerIsA
      ? fight.playerA.username
      : fight.playerB.username
    : null;

  return (
    <div>
      <Button
        variant="ghost"
        size="sm"
        className="mb-3 -ml-2 gap-1.5 text-muted-foreground"
        onClick={() => router.push("/fights")}
      >
        <ArrowLeft className="size-3.5" /> مبارزه‌ها
      </Button>
      <PageHeader
        title={`مبارزه‌ی ${fight.id}`}
        description={`${new Date(fight.foughtAt).toLocaleString("fa-IR")}، نسخه‌ی تنظیمات ${fight.gameConfigVersion}، شرط ${fight.stakeCoins.toLocaleString("fa-IR")} سکه (قفل)`}
      >
        {winnerName ? (
          <span className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 font-mono text-xs text-emerald-400">
            برنده: {winnerName}
          </span>
        ) : (
          <StatusBadge value="DRAW" className="px-3 py-1.5 text-xs" />
        )}
        <StatusBadge value={fight.settlementStatus} className="px-3 py-1.5 text-xs" />
        {fight.riskFlagged && <StatusBadge value="RISK_FLAGGED" className="px-3 py-1.5 text-xs" />}
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-2">
        <PlayerPanel
          side="A"
          username={fight.playerA.username}
          userId={fight.playerA.id}
          ratingBefore={fight.ratingBeforeA}
          combatRating={fight.combatRatingA}
          level={fight.levelA}
          loadout={fight.loadoutA}
          dailyBonus={fight.dailyBonusA}
          isWinner={winnerIsA}
        />
        <PlayerPanel
          side="B"
          username={fight.playerB.username}
          userId={fight.playerB.id}
          ratingBefore={fight.ratingBeforeB}
          combatRating={fight.combatRatingB}
          level={fight.levelB}
          loadout={fight.loadoutB}
          dailyBonus={fight.dailyBonusB}
          isWinner={winnerIsB}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">تسویه</CardTitle>
          </CardHeader>
          <CardContent>
            {fight.settlement ? (
              <div className="grid grid-cols-2 gap-3">
                <Field label="سهم برنده">{fight.settlement.winnerPayout.toLocaleString("fa-IR")} coins</Field>
                <Field label="سهم بازنده">{fight.settlement.loserPayout.toLocaleString("fa-IR")} coins</Field>
                <Field label="ردیف دفتر حساب">{fight.settlement.ledgerTxId}</Field>
                <Field label="وضعیت"><StatusBadge value={fight.settlementStatus} /></Field>
              </div>
            ) : (
              <div className="space-y-2">
                <StatusBadge value={fight.settlementStatus} />
                <p className="text-xs text-muted-foreground">
                  No settlement record on the ledger for this fight.
                  {fight.settlementStatus === "FAILED" &&
                    " Retry the failed night-pipeline settlement job from the Fights page."}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">نشانه‌های مشکوک</CardTitle>
          </CardHeader>
          <CardContent>
            {fight.riskIndicators.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {fight.riskIndicators.map((code) => (
                  <StatusBadge key={code} value={code} />
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">این مبارزه نشانه‌ی مشکوکی ندارد.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <ReplayViewer fight={fight} />

      <Card className="mt-4 border-sky-500/30 bg-sky-500/5">
        <CardContent className="flex items-start gap-2 pt-6 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0 text-sky-400" />
          <span>
            Settlement bugs are corrected via audited reconciliation, never by rewriting history.
            Fight outcomes and payouts are immutable; corrections appear as separate ledger adjustments
            with a case reference.
          </span>
        </CardContent>
      </Card>
    </div>
  );
}

export default function FightDetailPage() {
  return (
    <PermissionGate permission="fights.view">
      <FightDetailView />
    </PermissionGate>
  );
}
