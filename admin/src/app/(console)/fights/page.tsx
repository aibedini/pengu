"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { OctagonX, Search, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import {
  emergencyStopFights,
  getNightControl,
  nightControl,
  searchFights,
} from "@/lib/mock/api-ext";
import type { FightListItem, NightControlState } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const CONFIG_VERSIONS = ["ALL", "v1.0", "v1.1", "v1.2"];

function winnerLabel(f: FightListItem): string {
  if (!f.winnerId) return "DRAW";
  return f.winnerId === f.playerA.id ? f.playerA.username : f.playerB.username;
}

const columns: ColumnDef<FightListItem, unknown>[] = [
  {
    accessorKey: "id",
    header: "Fight ID",
    cell: ({ getValue }) => <span className="font-mono text-xs text-muted-foreground">{String(getValue())}</span>,
  },
  {
    accessorKey: "foughtAt",
    header: "Date",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString()}</span>
    ),
  },
  {
    id: "matchup",
    header: "Match",
    cell: ({ row }) => (
      <span className="font-medium">
        {row.original.playerA.username} <span className="text-muted-foreground">vs</span> {row.original.playerB.username}
      </span>
    ),
  },
  {
    id: "winner",
    header: "Winner",
    cell: ({ row }) =>
      row.original.winnerId ? (
        <span className="font-medium">{winnerLabel(row.original)}</span>
      ) : (
        <StatusBadge value="DRAW" />
      ),
  },
  {
    accessorKey: "stakeCoins",
    header: "Stake",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  {
    accessorKey: "gameConfigVersion",
    header: "Config",
    cell: ({ getValue }) => <span className="font-mono text-xs">{String(getValue())}</span>,
  },
  {
    accessorKey: "riskFlagged",
    header: "Risk",
    cell: ({ getValue }) =>
      getValue() ? (
        <span className="flex items-center gap-1 text-red-400">
          <ShieldAlert className="size-3.5" />
          <span className="font-mono text-[10px] tracking-wide">FLAGGED</span>
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
  {
    accessorKey: "settlementStatus",
    header: "Settlement",
    cell: ({ getValue }) => <StatusBadge value={String(getValue())} />,
  },
];

function NightPipeline({ night, onChanged }: { night: NightControlState; onChanged: () => Promise<void> }) {
  const { session, can } = useSession();
  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-sm">
          Night Pipeline
          <StatusBadge value={night.status} />
          {night.paused ? (
            <span className="font-mono text-[10px] tracking-wide text-red-400">PAUSED</span>
          ) : (
            <span className="font-mono text-[10px] tracking-wide text-emerald-400">RUNNING</span>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {night.paused && night.pauseReason && (
          <p className="text-xs text-muted-foreground">
            Pause reason: <span className="font-mono">{night.pauseReason}</span>
          </p>
        )}

        {night.failedJobs.length > 0 ? (
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Failed jobs</div>
            {night.failedJobs.map((job) => (
              <div
                key={job.id}
                className="flex flex-wrap items-center gap-3 rounded-md border border-red-500/30 bg-red-500/5 px-3 py-2"
              >
                <span className="font-mono text-xs">{job.id}</span>
                <StatusBadge value={job.step} />
                <span className="text-xs text-muted-foreground">{job.error}</span>
                {can("fights.control") && (
                  <ReasonDialog
                    trigger={<Button size="sm" variant="outline" disabled={!job.retryable}>Retry</Button>}
                    title={`Retry job ${job.id}`}
                    description="Retries the failed night-pipeline step. Retries are idempotent — stake locks, rewards, and rating changes are never duplicated."
                    confirmLabel="Retry job"
                    onConfirm={async (payload) => {
                      await nightControl("RETRY", job.id, admin, payload);
                      toast.success(`Job ${job.id} re-queued`);
                      await onChanged();
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">No failed jobs.</p>
        )}

        <div className="flex flex-wrap gap-2 pt-1">
          {can("fights.control") && !night.paused && (
            <ReasonDialog
              trigger={<Button size="sm" variant="outline">Pause before matchmaking</Button>}
              title="Pause night pipeline"
              description="Stops the pipeline before matchmaking starts. In-flight jobs finish; no new fights are simulated until resume."
              confirmLabel="Pause pipeline"
              onConfirm={async (payload) => {
                await nightControl("PAUSE", null, admin, payload);
                toast.success("Night pipeline paused");
                await onChanged();
              }}
            />
          )}
          {can("fights.control") && night.paused && (
            <ReasonDialog
              trigger={<Button size="sm" variant="outline">Resume</Button>}
              title="Resume night pipeline"
              description="Restarts the pipeline from the current step. Failed jobs must still be retried individually."
              confirmLabel="Resume pipeline"
              onConfirm={async (payload) => {
                await nightControl("RESUME", null, admin, payload);
                toast.success("Night pipeline resumed");
                await onChanged();
              }}
            />
          )}
          {can("fights.emergency_stop") && (
            <ReasonDialog
              trigger={
                <Button size="sm" variant="destructive">
                  <OctagonX className="size-3.5" /> Emergency stop
                </Button>
              }
              title="Emergency stop: pause new fights"
              description="Immediately pauses the fight pipeline and blocks new fight creation system-wide (PAUSE_NEW_FIGHTS). Use only for active incidents."
              confirmLabel="Emergency stop"
              destructive
              onConfirm={async (payload) => {
                await emergencyStopFights(admin, payload);
                toast.success("New fights paused system-wide");
                await onChanged();
              }}
            />
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function FightsExplorer() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [configVersion, setConfigVersion] = useState("ALL");
  const [riskOnly, setRiskOnly] = useState(false);
  const [fights, setFights] = useState<FightListItem[] | null>(null);
  const [night, setNight] = useState<NightControlState | null>(null);
  const [loading, setLoading] = useState(true);

  const loadNight = useCallback(async () => {
    setNight(await getNightControl());
  }, []);

  useEffect(() => {
    void loadNight();
  }, [loadNight]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      setFights(await searchFights({ q, configVersion, riskOnly }));
      setLoading(false);
    }, 200); // debounce
    return () => clearTimeout(t);
  }, [q, configVersion, riskOnly]);

  return (
    <div>
      <PageHeader
        title="Fight Operations"
        description="Fight explorer with server-side replay and settlement inspection. Results are immutable — corrections go through audited reconciliation only."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Fight ID or player username…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <Select value={configVersion} onValueChange={(v) => v && setConfigVersion(v)}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CONFIG_VERSIONS.map((v) => (
              <SelectItem key={v} value={v}>
                {v === "ALL" ? "All config versions" : v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant={riskOnly ? "default" : "outline"}
          onClick={() => setRiskOnly((v) => !v)}
          className="gap-1.5"
        >
          <ShieldAlert className="size-3.5" /> Risk-flagged only
        </Button>
        {fights ? (
          <span className="text-sm text-muted-foreground">
            {fights.length} fight{fights.length === 1 ? "" : "s"}
          </span>
        ) : null}
      </div>

      {night ? <NightPipeline night={night} onChanged={loadNight} /> : <Skeleton className="mb-4 h-40" />}

      <DataTable
        columns={columns}
        data={fights ?? []}
        emptyMessage={loading ? "Searching…" : "No fights match."}
        onRowClick={(fight) => router.push(`/fights/${fight.id}`)}
      />
    </div>
  );
}

export default function FightsPage() {
  return (
    <PermissionGate permission="fights.view">
      <FightsExplorer />
    </PermissionGate>
  );
}
