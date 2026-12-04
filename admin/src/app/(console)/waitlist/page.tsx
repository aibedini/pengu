"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { getWaitlistOverview, inviteWaitlistBatch } from "@/lib/mock/api";
import type { WaitlistOverview } from "@/lib/types";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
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

const BATCH_SIZES = [10, 25, 50] as const;

function Waitlist() {
  const { session, can } = useSession();
  const [data, setData] = useState<WaitlistOverview | null>(null);

  const load = useCallback(async () => {
    setData(await getWaitlistOverview());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data || !session) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
        <Skeleton className="h-96" />
      </div>
    );
  }

  const admin = { adminId: session.adminId, displayName: session.displayName };
  // maxActivePlayers = 0 means no cap (MAX_ACTIVE_PLAYERS=0).
  const uncapped = data.maxActivePlayers <= 0;
  const capacityPct = uncapped ? 0 : Math.round((data.activePlayerCount / data.maxActivePlayers) * 100);

  return (
    <div>
      <PageHeader
        title="Waitlist"
        description={`Invitations expire after ${data.inviteExpiryHours}h. Capacity is enforced by the backend — raising MAX_ACTIVE_PLAYERS is a separate audited configuration change.`}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Total waiting" value={data.totalWaiting.toLocaleString()} />
        <StatCard
          label="Oldest signup"
          value={data.oldestSignupAt ? new Date(data.oldestSignupAt).toLocaleDateString() : "—"}
        />
        <StatCard label="Invites available" value={uncapped ? "Unlimited" : data.invitationsAvailable.toLocaleString()} />
        <StatCard label="Active players" value={data.activePlayerCount.toLocaleString()} hint={uncapped ? "no cap" : `${capacityPct}% of cap`} />
        <StatCard label="Capacity" value={uncapped ? "No cap" : data.maxActivePlayers.toLocaleString()} hint="MAX_ACTIVE_PLAYERS" />
      </div>

      {can("waitlist.invite") && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-sm">Invite from waitlist</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {BATCH_SIZES.map((size) => (
              <ReasonDialog
                key={size}
                trigger={<Button variant="outline">Invite next {size}</Button>}
                title={`Invite next ${size} waitlisted players`}
                description={`Invitations are issued in signup order, capped at ${data.invitationsAvailable} available slots, and expire in ${data.inviteExpiryHours}h.`}
                confirmLabel={`Invite ${size}`}
                onConfirm={async (payload) => {
                  const res = await inviteWaitlistBatch(size, admin, payload);
                  toast.success(
                    `Invited ${res.invited} player${res.invited === 1 ? "" : "s"}` +
                      (res.skipped > 0 ? ` · ${res.skipped} skipped (capacity)` : ""),
                  );
                  await load();
                }}
              />
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">Queue</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  <TableHead>Username</TableHead>
                  <TableHead>Signed up</TableHead>
                  <TableHead>Referral</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Invite expires</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{entry.position}</TableCell>
                    <TableCell className="font-medium">{entry.username}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(entry.signedUpAt).toLocaleDateString()}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{entry.referralCode ?? "—"}</TableCell>
                    <TableCell><StatusBadge value={entry.status} /></TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {entry.inviteExpiresAt ? new Date(entry.inviteExpiresAt).toLocaleString() : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function WaitlistPage() {
  return (
    <PermissionGate permission="waitlist.view">
      <Waitlist />
    </PermissionGate>
  );
}
