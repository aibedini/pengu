"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, OctagonAlert } from "lucide-react";
import { getDashboard } from "@/lib/mock/api";
import type { DashboardStats, NightFightStatus } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { PermissionGate } from "@/components/permission-gate";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const PIPELINE: NightFightStatus[] = [
  "NOT_STARTED",
  "LOCKING",
  "MATCHMAKING",
  "SIMULATING",
  "SETTLING",
  "COMPLETED",
];

const PIPELINE_FA: Record<string, string> = {
  NOT_STARTED: "شروع نشده",
  LOCKING: "قفل کردن",
  MATCHMAKING: "جفت کردن",
  SIMULATING: "مبارزه",
  SETTLING: "تسویه",
  COMPLETED: "تمام",
};

function MidnightFightWidget({ night }: { night: DashboardStats["nightFight"] }) {
  const currentStep = PIPELINE.indexOf(night.status);
  const failed = night.status === "FAILED";

  const rows: [string, React.ReactNode][] = [
    ["بازیکن‌های آماده", night.eligiblePlayers.toLocaleString("fa-IR")],
    ["مبارزه‌های پیش‌بینی‌شده", night.expectedMatches.toLocaleString("fa-IR")],
    ["بی‌حریف‌ها", night.unmatchedPlayers.toLocaleString("fa-IR")],
    ["تجهیزات قفل‌شده", night.lockedLoadouts.toLocaleString("fa-IR")],
    ["شرط‌های قفل‌شده", night.lockedStakes.toLocaleString("fa-IR")],
    [
      "زمان جفت‌سازی",
      night.matchmakingAt ? new Date(night.matchmakingAt).toLocaleTimeString("fa-IR") : "—",
    ],
    ["شبیه‌سازی", <StatusBadge key="sim" value={night.simulationStatus} />],
    ["تسویه", <StatusBadge key="set" value={night.settlementStatus} />],
  ];

  return (
    <Card className={cn(failed && "border-red-500/50")}>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">مبارزه‌ی نیمه‌شب امشب</CardTitle>
        <StatusBadge value={night.status} />
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Pipeline stepper */}
        <div className="flex items-center gap-1">
          {PIPELINE.map((step, i) => {
            const done = !failed && i < currentStep;
            const current = !failed && i === currentStep;
            return (
              <div key={step} className="flex flex-1 flex-col gap-1.5">
                <div
                  className={cn(
                    "h-1.5 rounded-full",
                    failed
                      ? "bg-red-500/60"
                      : done
                        ? "bg-emerald-500"
                        : current
                          ? "animate-pulse bg-sky-400"
                          : "bg-muted",
                  )}
                />
                <span
                  className={cn(
                    "text-[10px] font-medium",
                    current ? "text-foreground" : "text-muted-foreground",
                  )}
                >
                  {PIPELINE_FA[step]}
                </span>
              </div>
            );
          })}
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
          {rows.map(([label, value]) => (
            <div key={label}>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
              <div className="mt-0.5 font-mono text-sm font-medium tabular-nums">{value}</div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

const ALERT_ICON = {
  CRITICAL: OctagonAlert,
  WARNING: AlertTriangle,
  INFO: Info,
} as const;

function Dashboard() {
  const [data, setData] = useState<DashboardStats | null>(null);

  useEffect(() => {
    void getDashboard().then(setData);
  }, []);

  if (!data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-64" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6" data-tour="dashboard-stats">
          {Array.from({ length: 12 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-56" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader title="داشبورد" description="بازی همین الان حالش خوب است؟">
        <StatusBadge value={data.systemStatus} className="text-xs" />
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <StatCard label="بازیکن‌های فعال" value={data.activePlayers.toLocaleString("fa-IR")} />
        <StatCard label="در صف انتظار" value={data.waitlistedPlayers.toLocaleString("fa-IR")} />
        <StatCard label="دعوت‌شده" value={data.invitedPlayers.toLocaleString("fa-IR")} />
        <StatCard label="آماده‌ی مبارزه‌ی امشب" value={data.eligibleForTonight.toLocaleString("fa-IR")} />
        <StatCard label="مبارزه‌های امشب" value={data.tonightMatchCount.toLocaleString("fa-IR")} />
        <StatCard
          label="بی‌موجودی برای مبارزه"
          value={data.playersMissingFightBalance}
          tone={data.playersMissingFightBalance > 0 ? "warn" : "default"}
        />
        <StatCard label="سکه‌ی نقد" value={data.totalCashCoins.toLocaleString("fa-IR")} />
        <StatCard label="سکه‌ی هدیه" value={data.totalVoucherCoins.toLocaleString("fa-IR")} />
        <StatCard
          label="واریزهای منتظر"
          value={data.pendingDeposits}
          tone={data.pendingDeposits > 10 ? "warn" : "default"}
        />
        <StatCard
          label="برداشت‌های منتظر"
          value={data.pendingWithdrawals}
          tone={data.pendingWithdrawals > 15 ? "warn" : "default"}
        />
        <StatCard label="هشدارهای تقلب" value={data.riskAlerts} tone={data.riskAlerts > 5 ? "warn" : "default"} />
        <StatCard
          label="مبارزه‌های خراب"
          value={data.fightFailures}
          tone={data.fightFailures > 0 ? "bad" : "good"}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2" data-tour="night-pipeline">
          <MidnightFightWidget night={data.nightFight} />
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">هشدارها</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.alerts.map((alert) => {
              const Icon = ALERT_ICON[alert.severity];
              return (
                <div
                  key={alert.id}
                  className={cn(
                    "flex items-start gap-2.5 rounded-md border p-3",
                    alert.severity === "CRITICAL" && "border-red-500/50 bg-red-500/5",
                    alert.acknowledged && "opacity-60",
                  )}
                >
                  <Icon
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      alert.severity === "CRITICAL" && "text-red-400",
                      alert.severity === "WARNING" && "text-amber-400",
                      alert.severity === "INFO" && "text-sky-400",
                    )}
                  />
                  <div className="min-w-0">
                    <div className="text-sm leading-snug">{alert.message}</div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {new Date(alert.createdAt).toLocaleString("fa-IR")}
                      {alert.acknowledged ? "، دیده شد" : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <PermissionGate permission="dashboard.view">
      <Dashboard />
    </PermissionGate>
  );
}
