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
    header: "تاریخ",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString("fa-IR")}</span>
    ),
  },
  { accessorKey: "username", header: "اسم بازیکن", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    id: "amount",
    header: "مبلغ",
    cell: ({ row }) => (
      <span className="font-mono tabular-nums">
        {row.original.amount.toLocaleString("fa-IR")} {row.original.token}
      </span>
    ),
  },
  { accessorKey: "network", header: "شبکه", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
  {
    accessorKey: "txHash",
    header: "هش تراکنش",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs text-muted-foreground">{String(getValue()).slice(0, 14)}…</span>
    ),
  },
  {
    id: "confirmations",
    header: "تأییدها",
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
  { accessorKey: "status", header: "وضعیت", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    accessorKey: "flags",
    header: "پرچم‌ها",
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
      <StatCard label="بدهی سکه به بازیکن‌ها" value={stats.totalUserCashLiability.toLocaleString("fa-IR")} hint="سکه‌ای که مال بازیکن‌هاست" />
      <StatCard label="سکه‌ی هدیه در گردش" value={stats.voucherSupply.toLocaleString("fa-IR")} hint="غیرنقدی" />
      <StatCard label="واریزهای تأییدشده‌ی امروز" value={stats.confirmedDepositsToday.toLocaleString("fa-IR")} />
      <StatCard label="برداشت‌های درخواستی" value={stats.withdrawalsRequested.toLocaleString("fa-IR")} />
      <StatCard label="برداشت‌های انجام‌شده" value={stats.withdrawalsConfirmed.toLocaleString("fa-IR")} />
      <StatCard label="کارمزد برداشت" value={stats.withdrawalFeesCollected.toLocaleString("fa-IR")} hint="جمع شده" />
      <StatCard label="خرج در بازار" value={stats.marketplaceSpend.toLocaleString("fa-IR")} />
      <StatCard label="سکه‌ی قفل مبارزه" value={stats.fightLocks.toLocaleString("fa-IR")} hint="سکه‌ی شرط‌بسته" />
      <StatCard label="گردش تسویه‌ی مبارزه" value={stats.fightSettlementVolume.toLocaleString("fa-IR")} />
      <StatCard
        label="تطبیق حساب"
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
        title="واریزها"
        description="مسیر هر واریز: دیده شد ← در حال بررسی ← تأیید شد ← به حساب رفت (یا رد شد)."
      />

      <FinanceStats stats={stats} />

      <div className="mt-6">
        <DataTable
          columns={columns}
          data={deposits}
          emptyMessage="هنوز واریزی نیست."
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
