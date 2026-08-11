"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  getConfigs,
  getFeatureFlags,
  publishConfig,
  toggleFeatureFlag,
} from "@/lib/mock/api-ext";
import type { FeatureFlag, GameConfig } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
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

function FeatureFlagsCard({ flags, onChanged }: { flags: FeatureFlag[]; onChanged: () => void }) {
  const { session, can } = useSession();
  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-sm">Feature flags</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Key</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>State</TableHead>
                {can("config.publish") && <TableHead className="w-28 text-right">Action</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {flags.map((flag) => (
                <TableRow key={flag.key}>
                  <TableCell className="font-mono text-xs">{flag.key}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{flag.description}</TableCell>
                  <TableCell>
                    <span
                      className={`font-mono text-xs ${flag.enabled ? "text-emerald-400" : "text-zinc-500"}`}
                    >
                      {flag.enabled ? "ENABLED" : "DISABLED"}
                    </span>
                  </TableCell>
                  {can("config.publish") && (
                    <TableCell className="text-right">
                      <ReasonDialog
                        trigger={
                          <Button size="sm" variant={flag.enabled ? "outline" : "default"}>
                            {flag.enabled ? "Disable" : "Enable"}
                          </Button>
                        }
                        title={`${flag.enabled ? "Disable" : "Enable"} ${flag.key}`}
                        description={flag.description}
                        confirmLabel={flag.enabled ? "Disable flag" : "Enable flag"}
                        onConfirm={async (payload) => {
                          await toggleFeatureFlag(flag.key, !flag.enabled, admin, payload);
                          toast.success(`${flag.key} ${flag.enabled ? "disabled" : "enabled"}`);
                          onChanged();
                        }}
                      />
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

function ConfigCard({ config, onChanged }: { config: GameConfig; onChanged: () => void }) {
  const { session, can } = useSession();
  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CardTitle className="font-mono text-sm">{config.version}</CardTitle>
          <StatusBadge value={config.state} />
        </div>
        {config.state === "DRAFT" && can("config.publish") && (
          <ReasonDialog
            trigger={<Button size="sm">Publish</Button>}
            title={`Publish ${config.version}`}
            description="Promotes this draft to the live game configuration. The currently published version is superseded; historical fights keep the version they were settled with."
            confirmLabel="Publish config"
            onConfirm={async (payload) => {
              await publishConfig(config.version, admin, payload);
              toast.success(`${config.version} published`);
              onChanged();
            }}
          />
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Created by</div>
            <div className="mt-0.5 text-sm">{config.createdBy}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Reviewed by</div>
            <div className="mt-0.5 text-sm">{config.reviewedBy ?? "—"}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wider text-muted-foreground">Published at</div>
            <div className="mt-0.5 font-mono text-xs tabular-nums">
              {config.publishedAt ? new Date(config.publishedAt).toLocaleString() : "—"}
            </div>
          </div>
        </div>
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1 rounded-md border p-3 text-sm">
          {Object.entries(config.values).map(([key, value]) => (
            <div key={key} className="col-span-2 grid grid-cols-subgrid">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="text-right font-mono tabular-nums">{String(value)}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

function Configuration() {
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
  const [configs, setConfigs] = useState<GameConfig[] | null>(null);

  const load = useCallback(async () => {
    const [f, c] = await Promise.all([getFeatureFlags(), getConfigs()]);
    setFlags(f);
    setConfigs(c);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!flags || !configs) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-56" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Configuration & Feature Flags"
        description="Versioned game configuration and runtime feature flags. Fights pin the exact config version used; publishing supersedes the previous version."
      />
      <FeatureFlagsCard flags={flags} onChanged={load} />
      <div className="mt-4 space-y-4">
        {configs.map((config) => (
          <ConfigCard key={config.version} config={config} onChanged={load} />
        ))}
      </div>
    </div>
  );
}

export default function ConfigurationPage() {
  return (
    <PermissionGate permission="config.view">
      <Configuration />
    </PermissionGate>
  );
}
