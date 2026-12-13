"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { getRiskRelationships, getRiskUsers, setRiskAction } from "@/lib/mock/api-ext";
import type { RiskRelationship, RiskUserRow } from "@/lib/types-ext";
import type { SensitiveActionPayload } from "@/lib/types";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { DataTable } from "@/components/data-table";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { TankWatch } from "./tank-watch";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type RiskAction = RiskUserRow["action"];

const ACTION_ORDER: Exclude<RiskAction, "NONE">[] = [
  "OBSERVE",
  "RESTRICT_WITHDRAWAL",
  "MANUAL_REVIEW",
  "SUSPENDED",
];

const ACTION_COPY: Record<Exclude<RiskAction, "NONE">, { label: string; title: string; description: string; destructive?: boolean }> = {
  OBSERVE: {
    label: "زیر نظر",
    title: "زیر نظر گرفتن بازیکن",
    description: "فقط بیشتر نگاهش می‌کنیم؛ هیچ محدودیتی در بازی یا برداشت ندارد.",
  },
  RESTRICT_WITHDRAWAL: {
    label: "بستن برداشت",
    title: "بستن برداشت",
    description: "تا بررسی تمام شود برداشت تازه نمی‌تواند بزند. موجودی و بازی دست نمی‌خورد.",
  },
  MANUAL_REVIEW: {
    label: "بررسی دستی",
    title: "فرستادن برای بررسی دستی",
    description: "حساب برای بررسی یک آدم علامت می‌خورد؛ محدودیت خودکاری ندارد.",
  },
  SUSPENDED: {
    label: "تعلیق",
    title: "تعلیق بازیکن",
    description: "بازی، بازار و برداشت بسته می‌شود. موجودی و تاریخچه دست نمی‌خورد.",
    destructive: true,
  },
};

function RiskActionButtons({
  row,
  onChanged,
}: {
  row: RiskUserRow;
  onChanged: () => void;
}) {
  const { session, can } = useSession();
  if (!session || !can("risk.act")) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const apply = (action: Exclude<RiskAction, "NONE">) => async (payload: SensitiveActionPayload) => {
    await setRiskAction(row.userId, action, admin, payload);
    toast.success(`اقدام ثبت شد: ${action}`);
    onChanged();
  };

  return (
    <div className="flex flex-wrap gap-1.5">
      {ACTION_ORDER.filter((a) => a !== row.action).map((action) => {
        const copy = ACTION_COPY[action];
        return (
          <ReasonDialog
            key={action}
            trigger={
              <Button size="sm" variant={copy.destructive ? "destructive" : "outline"}>
                {copy.label}
              </Button>
            }
            title={`${copy.title} — ${row.username}`}
            description={copy.description}
            confirmLabel={copy.label}
            destructive={copy.destructive}
            onConfirm={apply(action)}
          />
        );
      })}
    </div>
  );
}

function buildColumns(onChanged: () => void): ColumnDef<RiskUserRow, unknown>[] {
  return [
    {
      accessorKey: "username",
      header: "اسم بازیکن",
      cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span>,
    },
    {
      accessorKey: "status",
      header: "وضعیت",
      cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
    },
    {
      accessorKey: "riskScore",
      header: "امتیاز ریسک",
      cell: ({ getValue }) => {
        const score = Number(getValue());
        return (
          <span
            className={`font-mono tabular-nums ${score > 60 ? "text-red-400" : score > 30 ? "text-amber-400" : ""}`}
          >
            {score}
          </span>
        );
      },
    },
    {
      accessorKey: "reasonCodes",
      header: "دلیل‌ها",
      cell: ({ row }) => (
        <div className="flex max-w-xs flex-wrap gap-1">
          {row.original.reasonCodes.length ? (
            row.original.reasonCodes.map((code) => <StatusBadge key={code} value={code} />)
          ) : (
            <span className="text-xs text-muted-foreground">هیچ</span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "action",
      header: "کار",
      cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
    },
    {
      accessorKey: "flaggedAt",
      header: "علامت خورده",
      cell: ({ getValue }) => (
        <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString("fa-IR")}</span>
      ),
    },
    {
      id: "actions",
      header: "کارها",
      cell: ({ row }) => <RiskActionButtons row={row.original} onChanged={onChanged} />,
    },
  ];
}

function Risk() {
  const [rows, setRows] = useState<RiskUserRow[] | null>(null);
  const [relations, setRelations] = useState<RiskRelationship[]>([]);

  const load = useCallback(async () => {
    const [users, rels] = await Promise.all([getRiskUsers(), getRiskRelationships()]);
    setRows(users);
    setRelations(rels);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!rows) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const manualReviews = rows.filter((r) => r.action === "MANUAL_REVIEW").length;
  const suspended = rows.filter((r) => r.action === "SUSPENDED").length;
  const avgScore = rows.length ? Math.round(rows.reduce((sum, r) => sum + r.riskScore, 0) / rows.length) : 0;

  return (
    <div>
      <PageHeader
        title="تقلب و امنیت"
        description="هر امتیاز ریسک دلیل روشن دارد. اقدام‌ها پله‌پله‌اند: زیر نظر، بستن برداشت، بررسی دستی، تعلیق."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="بازیکن‌های علامت‌خورده" value={rows.length.toLocaleString("fa-IR")} />
        <StatCard label="بررسی‌های دستی" value={manualReviews.toLocaleString("fa-IR")} tone={manualReviews > 0 ? "warn" : "default"} />
        <StatCard label="معلق" value={suspended.toLocaleString("fa-IR")} tone={suspended > 0 ? "bad" : "default"} />
        <StatCard label="میانگین ریسک" value={avgScore} hint="از ۱۰۰، بین علامت‌خورده‌ها" />
      </div>

      <div className="mt-4">
        <DataTable columns={buildColumns(load)} data={rows} emptyMessage="بازیکن مشکوکی نداریم." />
      </div>

      <TankWatch />

      <Card className="mt-4 border-amber-500/40 bg-amber-500/5">
        <CardContent className="flex items-start gap-2 px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <span>
            نشانه‌های خودکار هیچ‌وقت موجودی کسی را نمی‌گیرند. هر امتیاز دلیل روشن دارد و هر اقدام را یک آدم تصمیم می‌گیرد.
          </span>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">رابطه‌ها</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>از</TableHead>
                  <TableHead>به</TableHead>
                  <TableHead>نوع</TableHead>
                  <TableHead>وزن</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {relations.map((rel, i) => (
                  <TableRow key={`${rel.fromUserId}-${rel.toUserId}-${rel.kind}-${i}`}>
                    <TableCell className="font-mono text-xs">{rel.fromUserId}</TableCell>
                    <TableCell className="font-mono text-xs">{rel.toUserId}</TableCell>
                    <TableCell>
                      <StatusBadge value={rel.kind} />
                    </TableCell>
                    <TableCell className="font-mono tabular-nums">{rel.weight}</TableCell>
                  </TableRow>
                ))}
                {!relations.length && (
                  <TableRow>
                    <TableCell colSpan={4} className="h-20 text-center text-muted-foreground">
                      رابطه‌ی مشکوکی پیدا نشد.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            نمودار رابطه‌ها (کیف پول، آی‌پی، معرف، حریف) بعداً اضافه می‌شود.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

export default function RiskPage() {
  return (
    <PermissionGate permission="risk.view">
      <Risk />
    </PermissionGate>
  );
}
