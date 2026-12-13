"use client";

import { useCallback, useEffect, useState } from "react";
import type { ColumnDef } from "@tanstack/react-table";
import { getAnalytics, getFinanceDashboard, getRetention } from "@/lib/mock/api-ext";
import type { AnalyticsOverview, FinanceDashboardStats, RetentionReport } from "@/lib/types-ext";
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
      <span className="w-16 shrink-0 text-right font-mono text-xs tabular-nums">{value.toLocaleString("fa-IR")}</span>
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
    header: "آیتم",
    cell: ({ getValue }) => <span className="font-mono text-xs font-medium">{String(getValue())}</span>,
  },
  {
    accessorKey: "pickRatePct",
    header: "میزان انتخاب",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toFixed(1)}%</span>,
  },
  {
    accessorKey: "winRatePct",
    header: "درصد برد",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toFixed(1)}%</span>,
  },
  {
    accessorKey: "ratingAdjustedDelta",
    header: "اختلاف با رتبه",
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
    header: "پرچم تعادل",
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
  const [ret, setRet] = useState<RetentionReport | null>(null);

  const load = useCallback(async () => {
    const [a, f, r] = await Promise.all([getAnalytics(), getFinanceDashboard(), getRetention().catch(() => null)]);
    setData(a);
    setFinance(f);
    setRet(r);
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
        title="آمار"
        description="قیف ورود، گردش اقتصاد و عددهای تعادل بازی."
      />

      <SectionTitle>محصول</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="بازیکن فعال روزانه" value={data.dailyActiveUsers.toLocaleString("fa-IR")} />
        <StatCard label="درصد فعال شدن" value={`${data.activationRatePct}%`} />
        <StatCard label="شرکت در مبارزه" value={`${data.dailyFightParticipationPct}%`} hint="از فعال‌های روز" />
        <StatCard label="خرید از بازار" value={`${data.marketplaceConversionPct}%`} />
        <StatCard label="میانگین خرید" value={data.avgItemSpend.toLocaleString("fa-IR")} hint="سکه برای هر خرید" />
        <StatCard label="برگشت روز بعد" value={`${data.retentionD1Pct}%`} />
        <StatCard label="برگشت هفته‌ی بعد" value={`${data.retentionD7Pct}%`} />
        <StatCard label="برگشت ماه بعد" value={`${data.retentionD30Pct ?? 0}%`} />
        <StatCard label="انجام مأموریت" value={`${data.taskCompletionPct}%`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">قیف ورود</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.funnel.map((stage) => (
              <BarRow key={stage.stage} label={stage.stage} value={stage.users} max={funnelMax} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">پخش برد و باخت</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <BarRow label="بردها" value={data.winLossDistribution.wins} max={winLossMax} tone="bg-emerald-500/60" />
            <BarRow label="باخت‌ها" value={data.winLossDistribution.losses} max={winLossMax} tone="bg-red-500/60" />
            <BarRow label="مساوی‌ها" value={data.winLossDistribution.draws} max={winLossMax} tone="bg-zinc-500/60" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">دسته‌های رتبه</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {data.ratingBuckets.map((bucket) => (
              <BarRow key={bucket.bucket} label={bucket.bucket} value={bucket.players} max={bucketMax} tone="bg-violet-500/60" />
            ))}
          </CardContent>
        </Card>
      </div>

      {ret && (
        <>
          <SectionTitle>ماندگاری</SectionTitle>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <StatCard label="فعال امروز" value={ret.dau.toLocaleString("fa-IR")} />
            <StatCard label="فعال ۷ روز" value={ret.wau.toLocaleString("fa-IR")} />
            <StatCard label="فعال ۳۰ روز" value={ret.mau.toLocaleString("fa-IR")} />
            {ret.retention.map((p) => (
              <StatCard key={p.day} label={`برگشت در روز ${p.day}`} value={`${p.percent}%`} hint={`${p.back} of ${p.cohort} sign-ups (last 60 days)`} />
            ))}
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">بازیکن‌ها کجا ول می‌کنند</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {ret.funnel.map((s) => (
                  <BarRow key={s.stage} label={s.stage} value={s.users} max={Math.max(...ret.funnel.map((f) => f.users), 1)} tone="bg-amber-500/60" />
                ))}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">ثبت‌نام‌های هر روز</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1 text-xs">
                {ret.cohorts.length === 0 && <p className="text-muted-foreground">در ۱۴ روز گذشته ثبت‌نامی نبوده.</p>}
                {ret.cohorts.map((c) => (
                  <div key={c.date} className="flex justify-between font-mono tabular-nums">
                    <span>{c.date}</span>
                    <span>{c.signed} signed</span>
                    <span>D1 {c.d1Pct}%</span>
                    <span>D7 {c.d7Pct}%</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        </>
      )}

      <SectionTitle>اقتصاد</SectionTitle>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="سکه‌ی هدیه در گردش" value={finance.voucherSupply.toLocaleString("fa-IR")} hint="سکه‌ی هدیه‌ی خرج‌نشده" />
        <StatCard label="خرج در بازار" value={finance.marketplaceSpend.toLocaleString("fa-IR")} hint="جای اصلی خرج سکه" />
        <StatCard label="سکه‌ی قفل مبارزه" value={finance.fightLocks.toLocaleString("fa-IR")} hint="شرط‌های قفل امروز" />
        <StatCard label="گردش تسویه‌ی مبارزه" value={finance.fightSettlementVolume.toLocaleString("fa-IR")} />
        <StatCard label="کارمزد برداشت" value={finance.withdrawalFeesCollected.toLocaleString("fa-IR")} hint="جمع شده" />
        <StatCard label="واریز امروز" value={finance.confirmedDepositsToday.toLocaleString("fa-IR")} hint="تأیید شده" />
        <StatCard label="بدهی سکه به بازیکن‌ها" value={finance.totalUserCashLiability.toLocaleString("fa-IR")} hint="جمع موجودی سکه‌ی بازیکن‌ها" />
        <StatCard
          label="تطبیق حساب"
          value={finance.reconciliationBalanced ? "BALANCED" : "MISMATCH"}
          tone={finance.reconciliationBalanced ? "good" : "bad"}
        />
      </div>

      <SectionTitle>تعادل بازی</SectionTitle>
      <DataTable
        columns={itemColumns}
        data={data.itemPerformance}
        emptyMessage="هنوز آماری از آیتم‌ها نیست."
      />
      <p className="mt-2 text-xs text-muted-foreground">
        درصد برد به‌تنهایی دلیل ضعیف کردن چیزی نیست؛ تصمیم تعادل را آدم با نگاه به رتبه، میزان انتخاب و رابطه‌ی ضدها می‌گیرد.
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
