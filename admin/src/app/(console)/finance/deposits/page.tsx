"use client";

import { useCallback, useEffect, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { getDeposits, getFinanceDashboard } from "@/lib/mock/api-ext";
import type { DepositRecord, FinanceDashboardStats } from "@/lib/types-ext";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { PermissionGate } from "@/components/permission-gate";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const columns: ColumnDef<DepositRecord, unknown>[] = [
  {
    accessorKey: "createdAt",
    header: "Date",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString()}</span>
    ),
  },
  { accessorKey: "username", header: "Username", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    id: "amount",
    header: "Amount",
    cell: ({ row }) => (
      <span className="font-mono tabular-nums">
        {row.original.amount.toLocaleString()} {row.original.token}
      </span>
    ),
  },
  { accessorKey: "network", header: "Network", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  {
    accessorKey: "txHash",
    header: "Tx hash",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs text-muted-foreground">{String(getValue()).slice(0, 14)}…</span>
    ),
  },
  {
    id: "confirmations",
    header: "Conf",
    cell: ({ row }) => {
      const { confirmations, requiredConfirmations } = row.original;
      return (
        <span
          className={`font-mono tabular-nums ${confirmations < requiredConfirmations ? "text-amber-400" : ""}`}
        >
          {confirmations}/{requiredConfirmations}
        </span>
      );
    },
  },
  { accessorKey: "status", header: "Status", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    accessorKey: "flags",
    header: "Flags",
    cell: ({ getValue }) => {
      const flags = getValue() as string[];
      if (!flags.length) return <span className="text-xs text-muted-foreground">—</span>;
      return (
        <div className="flex flex-wrap gap-1">
          {flags.map((f) => (
            <StatusBadge key={f} value={f} className="border-amber-500/40 bg-amber-500/10 text-amber-400" />
          ))}
        </div>
      );
    },
  },
];

function FinanceStats({ stats }: { stats: FinanceDashboardStats }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
      <StatCard label="User cash liability" value={stats.totalUserCashLiability.toLocaleString()} hint="CASH owed to players" />
      <StatCard label="Voucher supply" value={stats.voucherSupply.toLocaleString()} hint="non-cash" />
      <StatCard label="Deposits confirmed today" value={stats.confirmedDepositsToday.toLocaleString()} />
      <StatCard label="Withdrawals requested" value={stats.withdrawalsRequested.toLocaleString()} />
      <StatCard label="Withdrawals confirmed" value={stats.withdrawalsConfirmed.toLocaleString()} />
      <StatCard label="Withdrawal fees" value={stats.withdrawalFeesCollected.toLocaleString()} hint="collected" />
      <StatCard label="Marketplace spend" value={stats.marketplaceSpend.toLocaleString()} />
      <StatCard label="Fight locks" value={stats.fightLocks.toLocaleString()} hint="staked CASH" />
      <StatCard label="Fight settlement volume" value={stats.fightSettlementVolume.toLocaleString()} />
      <StatCard
        label="Reconciliation"
        value={stats.reconciliationBalanced ? "BALANCED" : "IMBALANCE"}
        hint={stats.reconciliationBalanced ? "assets = liabilities" : "assets ≠ liabilities — investigate"}
        tone={stats.reconciliationBalanced ? "good" : "bad"}
      />
    </div>
  );
}

function Deposits() {
  const [stats, setStats] = useState<FinanceDashboardStats | null>(null);
  const [deposits, setDeposits] = useState<DepositRecord[] | null>(null);

  const load = useCallback(async () => {
    const [s, d] = await Promise.all([getFinanceDashboard(), getDeposits()]);
    setStats(s);
    setDeposits(d);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!stats || !deposits) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Deposits"
        description="On-chain deposit pipeline: DETECTED → VERIFYING → CONFIRMED → CREDITED / REJECTED."
      />

      <FinanceStats stats={stats} />

      <div className="mt-6">
        <DataTable
          columns={columns}
          data={deposits}
          emptyMessage="No deposits recorded."
          rowClassName={(d) => (d.flags.length ? "bg-amber-500/5" : undefined)}
        />
      </div>

      <Card className="mt-4 border-sky-500/30 bg-sky-500/5">
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">
          Blockchain verification is backend-authoritative; admins cannot mark deposits confirmed visually.
          Flagged rows (amber) indicate reused transactions, wrong token/sender, or RPC disagreement — they are
          never credited automatically.
        </CardContent>
      </Card>
    </div>
  );
}

export default function DepositsPage() {
  return (
    <PermissionGate permission="deposits.view">
      <Deposits />
    </PermissionGate>
  );
}
