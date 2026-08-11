"use client";

import { useCallback, useEffect, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { getAnalytics, getFinanceDashboard } from "@/lib/mock/api-ext";
import type { AnalyticsOverview, FinanceDashboardStats } from "@/lib/types-ext";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { DataTable } from "@/components/data-table";
import { PermissionGate } from "@/components/permission-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

type ItemPerformance = AnalyticsOverview["itemPerformance"][number];

function BarRow({
  label,
  value,
  max,
  tone = "bg-sky-500/60",
}: {
  label: string;
  value: number;
  max: number;
  tone?: string;
}) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="flex items-center gap-3">
      <span className="w-36 shrink-0 truncate text-xs text-muted-foreground">{label}</span>
      <div className="h-4 flex-1 overflow-hidden rounded-sm bg-muted">
        <div className={`h-full rounded-sm ${tone}`} style={{ width: `${pct}%` }} />
      </div>
      <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums">{value.toLocaleString()}</span>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-3 mt-8 text-[11px] font-medium uppercase tracking-wider text-muted-foreground first:mt-0">
      {children}
    </h2>
  );
}

const itemColumns: ColumnDef<ItemPerformance, unknown>[] = [
  {
    accessorKey: "itemCode",
    header: "Item",
    cell: ({ getValue }) => <span className="font-mono text-xs font-medium">{String(getValue())}</span>,
  },
  {
    accessorKey: "pickRatePct",
    header: "Pick rate",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toFixed(1)}%</span>,
  },
  {
    accessorKey: "winRatePct",
    header: "Win rate",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toFixed(1)}%</span>,
  },
  {
    accessorKey: "ratingAdjustedDelta",
    header: "Rating-adj Δ",
    cell: ({ getValue }) => {
      const delta = Number(getValue());
      return (
        <span
          className={`font-mono tabular-nums ${delta > 0 ? "text-emerald-400" : delta < 0 ? "text-red-400" : ""}`}
        >
          {delta > 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2)}
        </span>
      );
    },
  },
  {
    accessorKey: "overpoweredFlag",
    header: "Balance flag",
    cell: ({ getValue }) =>
      getValue() ? (
        <StatusBadge value="OVERPOWERED" className="border-red-500/40 bg-red-500/10 text-red-400" />
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
];

function Analytics() {
  const [data, setData] = useState<AnalyticsOverview | null>(null);
  const [finance, setFinance] = useState<FinanceDashboardStats | null>(null);

  const load = useCallback(async () => {
    const [a, f] = await Promise.all([getAnalytics(), getFinanceDashboard()]);
    setData(a);
    setFinance(f);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data || !finance) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  const funnelMax = Math.max(...data.funnel.map((s) => s.users), 1);
  const winLossMax = Math.max(data.winLossDistribution.wins, data.winLossDistribution.losses, data.winLossDistribution.draws, 1);
  const bucketMax = Math.max(...data.ratingBuckets.map((b) => b.players), 1);

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Product funnels, economy flows, and game-balance telemetry."
      />

      <SectionTitle>Product</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Daily active users" value={data.dailyActiveUsers.toLocaleString()} />
        <StatCard label="Activation rate" value={`${data.activationRatePct}%`} />
        <StatCard label="Fight participation" value={`${data.dailyFightParticipationPct}%`} hint="of DAU, daily" />
        <StatCard label="Marketplace conversion" value={`${data.marketplaceConversionPct}%`} />
        <StatCard label="Avg item spend" value={data.avgItemSpend.toLocaleString()} hint="coins per purchase" />
        <StatCard label="Retention D1" value={`${data.retentionD1Pct}%`} />
        <StatCard label="Retention D7" value={`${data.retentionD7Pct}%`} />
        <StatCard label="Task completion" value={`${data.taskCompletionPct}%`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Activation funnel</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.funnel.map((stage) => (
              <BarRow key={stage.stage} label={stage.stage} value={stage.users} max={funnelMax} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Win / loss distribution</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <BarRow label="Wins" value={data.winLossDistribution.wins} max={winLossMax} tone="bg-emerald-500/60" />
            <BarRow label="Losses" value={data.winLossDistribution.losses} max={winLossMax} tone="bg-red-500/60" />
            <BarRow label="Draws" value={data.winLossDistribution.draws} max={winLossMax} tone="bg-zinc-500/60" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Rating buckets</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.ratingBuckets.map((bucket) => (
              <BarRow key={bucket.bucket} label={bucket.bucket} value={bucket.players} max={bucketMax} tone="bg-violet-500/60" />
            ))}
          </CardContent>
        </Card>
      </div>

      <SectionTitle>Economy</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Voucher supply" value={finance.voucherSupply.toLocaleString()} hint="outstanding voucher coins" />
        <StatCard label="Marketplace spend" value={finance.marketplaceSpend.toLocaleString()} hint="primary coin sink" />
        <StatCard label="Fight locks" value={finance.fightLocks.toLocaleString()} hint="stakes locked today" />
        <StatCard label="Fight settlement volume" value={finance.fightSettlementVolume.toLocaleString()} />
        <StatCard label="Withdrawal fees" value={finance.withdrawalFeesCollected.toLocaleString()} hint="collected" />
        <StatCard label="Deposits today" value={finance.confirmedDepositsToday.toLocaleString()} hint="confirmed" />
        <StatCard label="Cash liability" value={finance.totalUserCashLiability.toLocaleString()} hint="total user cash balances" />
        <StatCard
          label="Reconciliation"
          value={finance.reconciliationBalanced ? "BALANCED" : "MISMATCH"}
          tone={finance.reconciliationBalanced ? "good" : "bad"}
        />
      </div>

      <SectionTitle>Game balance</SectionTitle>
      <DataTable
        columns={itemColumns}
        data={data.itemPerformance}
        emptyMessage="No item performance data."
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Raw win rate alone never triggers a nerf — balance decisions use rating-adjusted deltas, pick rates, and
        counter relationships reviewed by a human.
      </p>
    </div>
  );
}

export default function AnalyticsPage() {
  return (
    <PermissionGate permission="analytics.view">
      <Analytics />
    </PermissionGate>
  );
}
