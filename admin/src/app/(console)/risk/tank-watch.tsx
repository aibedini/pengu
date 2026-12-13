"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { getRiskFlags, resolveRiskFlag } from "@/lib/mock/api-ext";
import { AdminApiError } from "@/lib/admin-api";
import type { RiskFlag } from "@/lib/types-ext";
import type { SensitiveActionPayload } from "@/lib/types";
import { useSession } from "@/lib/session";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { DataTable } from "@/components/data-table";
import { ReasonDialog } from "@/components/reason-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const KIND_TEXT: Record<RiskFlag["kind"], string> = {
  REPEAT_LOSS_TO_SAME: "Lost to the same fighter 2+ times in 14 nights",
  LOSS_STREAK: "6+ staked losses in a row",
  SHARED_IP_FIGHT: "با کسی جنگیده که از همان IP وارد می‌شود",
};

function detailText(detail: RiskFlag["detail"]): string {
  if (!detail) return "";
  return Object.entries(detail)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join("، ");
}

function ResolveButtons({ flag, onChanged }: { flag: RiskFlag; onChanged: () => void }) {
  const { can } = useSession();
  if (flag.resolvedAt || !can("risk.act")) return null;

  const resolve = (resolution: "CLEARED" | "ACTIONED") => async (payload: SensitiveActionPayload) => {
    try {
      await resolveRiskFlag(flag.id, resolution, payload);
      toast.success(resolution === "CLEARED" ? "پرچم پاک شد" : "پرچم رسیدگی‌شده علامت خورد");
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 409) {
        toast.info("یک مدیر دیگر این پرچم را بسته.");
      } else {
        throw err;
      }
    }
    onChanged();
  };

  const who = flag.otherUsername ? `${flag.username} vs ${flag.otherUsername}` : flag.username;
  return (
    <div className="flex flex-wrap gap-1.5">
      <ReasonDialog
        trigger={<Button size="sm" variant="outline">بی‌مشکل</Button>}
        title={`پاک کردن پرچم: ${who}`}
        description="بعد از بررسی چیز مشکوکی نبود. پرچم بسته می‌شود و کاری روی حساب انجام نمی‌شود."
        confirmLabel="بستن پرچم"
        onConfirm={resolve("CLEARED")}
      />
      <ReasonDialog
        trigger={<Button size="sm" variant="destructive">اقدام شد</Button>}
        title={`رسیدگی شد: ${who}`}
        description="ثبت کنید که اقدام کرده‌اید. این فقط پرچم را می‌بندد؛ خود اقدام را در جدول بالا انجام دهید."
        confirmLabel="اقدام شد"
        destructive
        onConfirm={resolve("ACTIONED")}
      />
    </div>
  );
}

function columns(onChanged: () => void): ColumnDef<RiskFlag, unknown>[] {
  return [
    { accessorKey: "night", header: "شب", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    {
      accessorKey: "kind",
      header: "نشانه",
      cell: ({ row }) => (
        <div className="max-w-xs space-y-1">
          <StatusBadge value={row.original.kind} />
          <p className="text-xs text-muted-foreground">{KIND_TEXT[row.original.kind] ?? row.original.kind}</p>
        </div>
      ),
    },
    { accessorKey: "username", header: "بازیکن", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
    {
      accessorKey: "otherUsername",
      header: "طرف مقابل",
      cell: ({ row }) => row.original.otherUsername ?? <span className="text-xs text-muted-foreground">—</span>,
    },
    {
      accessorKey: "detail",
      header: "جزئیات",
      cell: ({ row }) => (
        <div className="max-w-xs text-xs text-muted-foreground">
          {detailText(row.original.detail)}
          {row.original.clusterId && <p className="mt-1">با طرف مقابل یک نفرند (چندحسابی)</p>}
        </div>
      ),
    },
    {
      accessorKey: "resolution",
      header: "وضعیت",
      cell: ({ row }) => <StatusBadge value={row.original.resolution ?? "OPEN"} />,
    },
    { id: "actions", header: "کارها", cell: ({ row }) => <ResolveButtons flag={row.original} onChanged={onChanged} /> },
  ];
}

/** Tank-watch: review flags raised after each night. Never an automatic punishment. */
export function TankWatch() {
  const [openOnly, setOpenOnly] = useState(true);
  const [flags, setFlags] = useState<RiskFlag[] | null>(null);
  const [failed, setFailed] = useState(false);

  const [reload, setReload] = useState(0);
  const load = useCallback(() => setReload((n) => n + 1), []);

  useEffect(() => {
    let live = true;
    getRiskFlags(openOnly).then(
      (items) => { if (live) { setFailed(false); setFlags(items); } },
      () => { if (live) setFailed(true); },
    );
    return () => { live = false; };
  }, [openOnly, reload]);

  const count = (kind: RiskFlag["kind"]) => (flags ?? []).filter((f) => f.kind === kind && !f.resolvedAt).length;

  return (
    <Card className="mt-4">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-sm">پرچم‌های باخت عمدی</CardTitle>
        <div className="flex gap-1.5" role="group" aria-label="کدام پرچم‌ها">
          <Button size="sm" variant={openOnly ? "default" : "outline"} aria-pressed={openOnly} onClick={() => { setFlags(null); setOpenOnly(true); }}>
            باز
          </Button>
          <Button size="sm" variant={!openOnly ? "default" : "outline"} aria-pressed={!openOnly} onClick={() => { setFlags(null); setOpenOnly(false); }}>
            همه
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          Raised after each night when fights look like someone is losing on purpose. A flag is only a prompt to
          look; it never changes a balance or a fight. Closing one is audited.
        </p>
        {failed ? (
          <div className="flex items-center justify-between rounded-md border border-red-500/40 px-3 py-2 text-sm">
            <span>پرچم‌ها باز نشد.</span>
            <Button size="sm" variant="outline" onClick={() => { setFailed(false); setFlags(null); load(); }}>دوباره</Button>
          </div>
        ) : !flags ? (
          <Skeleton className="h-48" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatCard label="باخت پشت سر هم به یک نفر" value={count("REPEAT_LOSS_TO_SAME")} tone={count("REPEAT_LOSS_TO_SAME") ? "warn" : "default"} />
              <StatCard label="باخت‌های پشت سر هم" value={count("LOSS_STREAK")} tone={count("LOSS_STREAK") ? "warn" : "default"} />
              <StatCard label="مبارزه با آی‌پی مشترک" value={count("SHARED_IP_FIGHT")} tone={count("SHARED_IP_FIGHT") ? "bad" : "default"} />
            </div>
            <DataTable columns={columns(load)} data={flags} emptyMessage={openOnly ? "No open flags. Nothing to review." : "هنوز پرچمی نیست."} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
