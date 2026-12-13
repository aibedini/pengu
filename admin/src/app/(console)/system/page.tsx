"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { getEmergencyState, getSystemHealth, setEmergencyPause } from "@/lib/mock/api-ext";
import type { EmergencySubsystem, SystemHealth } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{children}</div>
    </div>
  );
}

const pctTone = (v: number) => (v > 80 ? "warn" : "default");

function HealthOverview({ health }: { health: SystemHealth }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
        <StatCard label="سالم بودن API" value={`${health.apiUptimePct.toFixed(2)}%`} />
        <StatCard label="CPU" value={`${health.cpuPct}%`} tone={pctTone(health.cpuPct)} />
        <StatCard label="RAM" value={`${health.ramPct}%`} tone={pctTone(health.ramPct)} />
        <StatCard label="Disk" value={`${health.diskPct}%`} tone={pctTone(health.diskPct)} />
        <StatCard
          label="اتصال‌های پایگاه داده"
          value={`${health.pgConnections}/${health.pgMaxConnections}`}
          tone={health.pgConnections / health.pgMaxConnections > 0.8 ? "warn" : "default"}
        />
        <StatCard label="تأخیر پایگاه داده" value={`${health.pgLatencyMs} ms`} />
        <Card className="gap-0 py-0">
          <CardContent className="px-4 py-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">کارگرها</div>
            <div className="mt-2">
              <StatusBadge value={health.workerStatus} />
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">کار شبانه</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-3 gap-3">
            <Field label="آخرین اجرا">{new Date(health.nightlyJob.lastRunAt).toLocaleString("fa-IR")}</Field>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-muted-foreground">وضعیت</div>
              <div className="mt-1">
                <StatusBadge value={health.nightlyJob.status} />
              </div>
            </div>
            <Field label="مدت">{health.nightlyJob.durationSec}s</Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">پشتیبان‌ها</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Field label="آخرین موفق">{new Date(health.backup.lastSuccessAt).toLocaleString("fa-IR")}</Field>
              <Field label="حجم">{health.backup.sizeMb.toLocaleString("fa-IR")} MB</Field>
              <Field label="آخرین آزمایش بازیابی">{new Date(health.backup.lastRestoreTestAt).toLocaleString("fa-IR")}</Field>
            </div>
            {health.backup.overdue && (
              <Alert variant="destructive">
                <AlertTriangle />
                <AlertTitle>پشتیبان عقب افتاده</AlertTitle>
                <AlertDescription>
                  آخرین پشتیبان موفق قدیمی‌تر از حد مجاز است. همین الان بررسی کنید.
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">سرویس‌های بلاک‌چین</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>اسم</TableHead>
                  <TableHead>نقش</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead className="text-right">تأخیر</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {health.rpc.map((rpc) => (
                  <TableRow key={rpc.name}>
                    <TableCell className="font-medium">{rpc.name}</TableCell>
                    <TableCell><StatusBadge value={rpc.role} /></TableCell>
                    <TableCell><StatusBadge value={rpc.up ? "OPERATIONAL" : "OUTAGE"} /></TableCell>
                    <TableCell
                      className={`text-right font-mono tabular-nums ${rpc.latencyMs > 1000 ? "text-amber-400" : ""}`}
                    >
                      {rpc.latencyMs} ms
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">کلیدهای سرویس‌ها این‌جا نشان داده نمی‌شوند.</p>
        </CardContent>
      </Card>
    </>
  );
}

function EmergencyOperations({
  subsystems,
  onChanged,
}: {
  subsystems: EmergencySubsystem[];
  onChanged: () => void;
}) {
  const { session, can } = useSession();
  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  return (
    <section className="mt-6 rounded-lg border border-red-500/40 p-4">
      <div className="flex items-center gap-2">
        <AlertTriangle className="size-4 text-red-400" />
        <h2 className="text-sm font-semibold uppercase tracking-wider text-red-400">دکمه‌های اضطراری</h2>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        بستن هر بخش همان لحظه اعمال و ثبت می‌شود. کارهای خیلی حساس ممکن است تأیید نفر دوم بخواهند.
      </p>
      <div className="mt-3 divide-y rounded-md border border-red-500/20">
        {subsystems.map((sub) => (
          <div key={sub.key} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
            <div className="min-w-44">
              <div className="text-sm font-medium">{sub.label}</div>
              <div className="font-mono text-[11px] text-muted-foreground">{sub.key}</div>
            </div>
            <StatusBadge value={sub.paused ? "PAUSED" : "RUNNING"} />
            <div className="min-w-0 flex-1 text-xs text-muted-foreground">
              {sub.paused ? (
                <span>
                  بسته‌شده توسط <span className="font-medium text-foreground">{sub.pausedBy}</span>
                  {sub.pausedAt ? `، ${new Date(sub.pausedAt).toLocaleString("fa-IR")}` : ""}
                  {sub.pauseReason ? (
                    <>
                      <br />
                      <span className="text-red-300/80">{sub.pauseReason}</span>
                    </>
                  ) : null}
                </span>
              ) : (
                "عادی کار می‌کند."
              )}
            </div>
            {can("emergency.execute") && (
              <ReasonDialog
                trigger={
                  sub.paused ? (
                    <Button size="sm" variant="outline">ادامه</Button>
                  ) : (
                    <Button size="sm" variant="destructive">ببند</Button>
                  )
                }
                title={`${sub.paused ? "راه انداختن دوباره‌ی" : "متوقف کردن"} ${sub.label}`}
                description={
                  sub.paused
                    ? `${sub.label} دوباره راه می‌افتد. توقفش در کارنامه می‌ماند.`
                    : `${sub.label} همین حالا می‌ایستد و تا وقتی دوباره راهش نیندازید بازیکن‌ها اثرش را می‌بینند.`
                }
                confirmLabel={sub.paused ? "راه انداختن دوباره" : "متوقف کردن"}
                destructive={!sub.paused}
                onConfirm={async (payload) => {
                  await setEmergencyPause(sub.key, !sub.paused, admin, payload);
                  toast.success(`${sub.label} ${sub.paused ? "resumed" : "paused"}`);
                  onChanged();
                }}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function System() {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [subsystems, setSubsystems] = useState<EmergencySubsystem[] | null>(null);

  const load = useCallback(async () => {
    const [h, e] = await Promise.all([getSystemHealth(), getEmergencyState()]);
    setHealth(h);
    setSubsystems(e);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!health || !subsystems) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-7">
          {Array.from({ length: 7 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="سلامت سیستم"
        description="سرورها، کار شبانه، پشتیبان‌ها و سرویس‌های بلاک‌چین."
      />
      <HealthOverview health={health} />
      <EmergencyOperations subsystems={subsystems} onChanged={load} />
    </div>
  );
}

export default function SystemPage() {
  return (
    <PermissionGate permission="system.view">
      <System />
    </PermissionGate>
  );
}
