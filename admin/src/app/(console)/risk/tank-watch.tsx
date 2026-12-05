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
  SHARED_IP_FIGHT: "Fought someone who signs in from the same IP",
};

function detailText(detail: RiskFlag["detail"]): string {
  if (!detail) return "";
  return Object.entries(detail)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
}

function ResolveButtons({ flag, onChanged }: { flag: RiskFlag; onChanged: () => void }) {
  const { can } = useSession();
  if (flag.resolvedAt || !can("risk.act")) return null;

  const resolve = (resolution: "CLEARED" | "ACTIONED") => async (payload: SensitiveActionPayload) => {
    try {
      await resolveRiskFlag(flag.id, resolution, payload);
      toast.success(resolution === "CLEARED" ? "Flag cleared" : "Flag marked as actioned");
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 409) {
        toast.info("Another admin already closed this flag.");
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
        trigger={<Button size="sm" variant="outline">Clear</Button>}
        title={`Clear flag — ${who}`}
        description="Nothing suspicious after review. The flag closes and no action is taken on the account."
        confirmLabel="Clear flag"
        onConfirm={resolve("CLEARED")}
      />
      <ReasonDialog
        trigger={<Button size="sm" variant="destructive">Actioned</Button>}
        title={`Mark actioned — ${who}`}
        description="Record that you took action (for example a risk action on the account). This only closes the flag; apply the account action separately in the table above."
        confirmLabel="Mark actioned"
        destructive
        onConfirm={resolve("ACTIONED")}
      />
    </div>
  );
}

function columns(onChanged: () => void): ColumnDef<RiskFlag, unknown>[] {
  return [
    { accessorKey: "night", header: "Night", cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span> },
    {
      accessorKey: "kind",
      header: "Signal",
      cell: ({ row }) => (
        <div className="max-w-xs space-y-1">
          <StatusBadge value={row.original.kind} />
          <p className="text-xs text-muted-foreground">{KIND_TEXT[row.original.kind] ?? row.original.kind}</p>
        </div>
      ),
    },
    { accessorKey: "username", header: "Player", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
    {
      accessorKey: "otherUsername",
      header: "Other side",
      cell: ({ row }) => row.original.otherUsername ?? <span className="text-xs text-muted-foreground">—</span>,
    },
    {
      accessorKey: "detail",
      header: "Detail",
      cell: ({ row }) => (
        <div className="max-w-xs text-xs text-muted-foreground">
          {detailText(row.original.detail)}
          {row.original.clusterId && <p className="mt-1">Same cluster as the other side</p>}
        </div>
      ),
    },
    {
      accessorKey: "resolution",
      header: "State",
      cell: ({ row }) => <StatusBadge value={row.original.resolution ?? "OPEN"} />,
    },
    { id: "actions", header: "Actions", cell: ({ row }) => <ResolveButtons flag={row.original} onChanged={onChanged} /> },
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
        <CardTitle className="text-sm">Tank-watch flags</CardTitle>
        <div className="flex gap-1.5" role="group" aria-label="Which flags">
          <Button size="sm" variant={openOnly ? "default" : "outline"} aria-pressed={openOnly} onClick={() => { setFlags(null); setOpenOnly(true); }}>
            Open
          </Button>
          <Button size="sm" variant={!openOnly ? "default" : "outline"} aria-pressed={!openOnly} onClick={() => { setFlags(null); setOpenOnly(false); }}>
            All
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
            <span>Could not load flags.</span>
            <Button size="sm" variant="outline" onClick={() => { setFailed(false); setFlags(null); load(); }}>Retry</Button>
          </div>
        ) : !flags ? (
          <Skeleton className="h-48" />
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <StatCard label="Repeat losses to same" value={count("REPEAT_LOSS_TO_SAME")} tone={count("REPEAT_LOSS_TO_SAME") ? "warn" : "default"} />
              <StatCard label="Loss streaks" value={count("LOSS_STREAK")} tone={count("LOSS_STREAK") ? "warn" : "default"} />
              <StatCard label="Shared-IP fights" value={count("SHARED_IP_FIGHT")} tone={count("SHARED_IP_FIGHT") ? "bad" : "default"} />
            </div>
            <DataTable columns={columns(load)} data={flags} emptyMessage={openOnly ? "No open flags. Nothing to review." : "No flags yet."} />
          </>
        )}
      </CardContent>
    </Card>
  );
}
