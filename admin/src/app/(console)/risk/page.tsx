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
    label: "Observe",
    title: "Mark player for observation",
    description: "Elevated monitoring only. No gameplay, marketplace, or withdrawal restrictions are applied.",
  },
  RESTRICT_WITHDRAWAL: {
    label: "Restrict withdrawal",
    title: "Restrict withdrawals",
    description: "Blocks new withdrawal requests pending review. Balances remain untouched and play is unaffected.",
  },
  MANUAL_REVIEW: {
    label: "Manual review",
    title: "Queue for manual review",
    description: "Flags the account for a human risk reviewer. No automatic restrictions are applied.",
  },
  SUSPENDED: {
    label: "Suspend",
    title: "Suspend player",
    description: "Blocks play, marketplace, and withdrawal requests. Never confiscates balances or alters history.",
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
    toast.success(`Risk action set: ${action}`);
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
      header: "Username",
      cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
    },
    {
      accessorKey: "riskScore",
      header: "Risk score",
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
      header: "Reason codes",
      cell: ({ row }) => (
        <div className="flex max-w-xs flex-wrap gap-1">
          {row.original.reasonCodes.length ? (
            row.original.reasonCodes.map((code) => <StatusBadge key={code} value={code} />)
          ) : (
            <span className="text-xs text-muted-foreground">none</span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "action",
      header: "Action",
      cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
    },
    {
      accessorKey: "flaggedAt",
      header: "Flagged",
      cell: ({ getValue }) => (
        <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString()}</span>
      ),
    },
    {
      id: "actions",
      header: "Actions",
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
        title="Risk & Fraud"
        description="Risk scores always ship with transparent reason codes. Actions are graduated: observe, restrict, review, suspend."
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Flagged users" value={rows.length.toLocaleString()} />
        <StatCard label="Manual reviews" value={manualReviews.toLocaleString()} tone={manualReviews > 0 ? "warn" : "default"} />
        <StatCard label="Suspended" value={suspended.toLocaleString()} tone={suspended > 0 ? "bad" : "default"} />
        <StatCard label="Avg risk score" value={avgScore} hint="of 100 across flagged users" />
      </div>

      <div className="mt-4">
        <DataTable columns={buildColumns(load)} data={rows} emptyMessage="No flagged users." />
      </div>

      <TankWatch />

      <Card className="mt-4 border-amber-500/40 bg-amber-500/5">
        <CardContent className="flex items-start gap-2 px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-400" />
          <span>
            Weak automated signals never permanently confiscate balances. Every score is explainable via reason
            codes, and enforcement requires a human decision recorded in the audit log.
          </span>
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">Relationships</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>From</TableHead>
                  <TableHead>To</TableHead>
                  <TableHead>Kind</TableHead>
                  <TableHead>Weight</TableHead>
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
                      No relationships detected.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            Relationship graph visualization (wallet / IP / referral / opponent clusters) comes later.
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
