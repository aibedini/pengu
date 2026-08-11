"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  cancelInvite,
  getUser,
  inviteUser,
  suspendUser,
  unsuspendUser,
} from "@/lib/mock/api";
import type { AdminUserDetail } from "@/lib/types";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { GrantDialog } from "./grant-dialog";
import { PenguinTab } from "./penguin-tab";
import { InventoryTab } from "./inventory-tab";
import { SupportTab } from "./support-tab";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{children}</div>
    </div>
  );
}

function SensitiveField({ label, value }: { label: string; value: string | null }) {
  const { can } = useSession();
  if (!can("users.view_sensitive")) {
    return (
      <div>
        <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
        <div className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
          <Lock className="size-3" /> Restricted
        </div>
      </div>
    );
  }
  return <Field label={label}>{value ?? "—"}</Field>;
}

function UserActions({ user, onChanged }: { user: AdminUserDetail; onChanged: () => void }) {
  const { session, can } = useSession();
  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const run = (fn: typeof suspendUser, successMsg: string) => async (payload: Parameters<typeof suspendUser>[2]) => {
    await fn(user.id, admin, payload);
    toast.success(successMsg);
    onChanged();
  };

  return (
    <>
      {user.status === "WAITLISTED" && can("users.invite") && (
        <ReasonDialog
          trigger={<Button size="sm">Invite</Button>}
          title={`Invite ${user.username}`}
          description="Sends an activation invitation. Subject to the active-player capacity cap."
          confirmLabel="Send invitation"
          onConfirm={run(inviteUser, "Invitation sent")}
        />
      )}
      {user.status === "INVITED" && can("users.cancel_invite") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="outline">Cancel invite</Button>}
          title={`Cancel invitation for ${user.username}`}
          description="The invitation is revoked and the player returns to the waitlist."
          confirmLabel="Cancel invitation"
          onConfirm={run(cancelInvite, "Invitation cancelled")}
        />
      )}
      {user.status === "ACTIVE" && can("users.suspend") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="destructive">Suspend</Button>}
          title={`Suspend ${user.username}`}
          description="Blocks play, marketplace, and withdrawal requests. Does not touch balances or history."
          confirmLabel="Suspend user"
          destructive
          onConfirm={run(suspendUser, "User suspended")}
        />
      )}
      {user.status === "SUSPENDED" && can("users.unsuspend") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="outline">Unsuspend</Button>}
          title={`Unsuspend ${user.username}`}
          description="Restores normal access. The suspension remains in the audit log."
          confirmLabel="Unsuspend user"
          onConfirm={run(unsuspendUser, "User unsuspended")}
        />
      )}
    </>
  );
}

function UserDetail() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const { can } = useSession();
  const [user, setUser] = useState<AdminUserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setUser(await getUser(params.id));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load user");
    }
  }, [params.id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (error) {
    return (
      <div className="p-6 text-sm text-red-400">{error}</div>
    );
  }

  if (!user) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-40" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <div>
      <Button variant="ghost" size="sm" className="mb-3 -ml-2 gap-1.5 text-muted-foreground" onClick={() => router.push("/players")}>
        <ArrowLeft className="size-3.5" /> Players
      </Button>
      <PageHeader
        title={user.username}
        description={`${user.id} · joined ${new Date(user.joinedAt).toLocaleDateString()}`}
      >
        <StatusBadge value={user.status} className="text-xs" />
        <GrantDialog userId={user.id} username={user.username} />
        <UserActions user={user} onChanged={load} />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Account</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="Status"><StatusBadge value={user.status} /></Field>
            <Field label="Level">{user.level}</Field>
            <Field label="Activated">{user.activatedAt ? new Date(user.activatedAt).toLocaleDateString() : "—"}</Field>
            <Field label="Last active">{new Date(user.lastActiveAt).toLocaleString()}</Field>
            <SensitiveField label="Email" value={user.email} />
            <SensitiveField label="Wallet" value={user.walletAddress ? `${user.walletAddress.slice(0, 10)}…` : null} />
            <Field label="Referral code">{user.referralCode}</Field>
            <Field label="Referred by">{user.referredBy ?? "—"}</Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Progression</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="Rating">{user.rating}</Field>
            <Field label="Combat rating">{user.combatRating}</Field>
            <Field label="Fights">{user.fightHistory.length}</Field>
            <Field label="Win rate">
              {user.fightHistory.length
                ? `${Math.round((user.fightHistory.filter((f) => f.result === "WIN").length / user.fightHistory.length) * 100)}%`
                : "—"}
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Balances &amp; Risk</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="Cash coins">{user.cashCoins.toLocaleString()}</Field>
            <Field label="Voucher coins">{user.voucherCoins.toLocaleString()}</Field>
            <Field label="Risk score">
              <span className={user.riskScore > 60 ? "text-red-400" : user.riskScore > 30 ? "text-amber-400" : ""}>
                {user.riskScore}/100
              </span>
            </Field>
            <Field label="Risk signals">{user.riskReasonCodes.length || "none"}</Field>
          </CardContent>
          {user.riskReasonCodes.length > 0 && (
            <CardContent className="pt-0">
              <div className="flex flex-wrap gap-1.5">
                {user.riskReasonCodes.map((code) => (
                  <StatusBadge key={code} value={code} />
                ))}
              </div>
            </CardContent>
          )}
        </Card>
      </div>

      <Tabs defaultValue="fights" className="mt-6">
        <TabsList>
          <TabsTrigger value="fights">Fights ({user.fightHistory.length})</TabsTrigger>
          {can("penguins.view") && <TabsTrigger value="penguin">Penguin</TabsTrigger>}
          {can("inventory.view") && <TabsTrigger value="inventory">Inventory</TabsTrigger>}
          <TabsTrigger value="deposits" disabled={!can("users.view_sensitive")}>
            Deposits ({user.depositHistory.length})
          </TabsTrigger>
          <TabsTrigger value="withdrawals" disabled={!can("users.view_sensitive")}>
            Withdrawals ({user.withdrawalHistory.length})
          </TabsTrigger>
          <TabsTrigger value="support">Support</TabsTrigger>
        </TabsList>

        <TabsContent value="fights" className="mt-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Opponent</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead>Stake</TableHead>
                  <TableHead>Rating Δ</TableHead>
                  <TableHead>Config</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.fightHistory.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="text-xs text-muted-foreground">{new Date(f.foughtAt).toLocaleString()}</TableCell>
                    <TableCell className="font-medium">{f.opponentUsername}</TableCell>
                    <TableCell><StatusBadge value={f.result} /></TableCell>
                    <TableCell className="font-mono tabular-nums">{f.stakeCoins}</TableCell>
                    <TableCell className={`font-mono tabular-nums ${f.ratingDelta > 0 ? "text-emerald-400" : f.ratingDelta < 0 ? "text-red-400" : ""}`}>
                      {f.ratingDelta > 0 ? `+${f.ratingDelta}` : f.ratingDelta}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{f.gameConfigVersion}</TableCell>
                  </TableRow>
                ))}
                {!user.fightHistory.length && (
                  <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">No fights yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="deposits" className="mt-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Token</TableHead>
                  <TableHead>Network</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Tx hash</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.depositHistory.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="text-xs text-muted-foreground">{new Date(d.createdAt).toLocaleString()}</TableCell>
                    <TableCell className="font-mono tabular-nums">{d.amount} {d.token}</TableCell>
                    <TableCell>{d.token}</TableCell>
                    <TableCell>{d.network}</TableCell>
                    <TableCell><StatusBadge value={d.status} /></TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{d.txHash.slice(0, 14)}…</TableCell>
                  </TableRow>
                ))}
                {!user.depositHistory.length && (
                  <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">No deposits.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="withdrawals" className="mt-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Requested</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Fee</TableHead>
                  <TableHead>Net</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.withdrawalHistory.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="text-xs text-muted-foreground">{new Date(w.requestedAt).toLocaleString()}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.amount}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.fee}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.netAmount}</TableCell>
                    <TableCell><StatusBadge value={w.status} /></TableCell>
                  </TableRow>
                ))}
                {!user.withdrawalHistory.length && (
                  <TableRow><TableCell colSpan={5} className="h-20 text-center text-muted-foreground">No withdrawals.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {can("penguins.view") && (
          <TabsContent value="penguin" className="mt-4">
            <PenguinTab userId={user.id} />
          </TabsContent>
        )}

        {can("inventory.view") && (
          <TabsContent value="inventory" className="mt-4">
            <InventoryTab userId={user.id} />
          </TabsContent>
        )}

        <TabsContent value="support" className="mt-4">
          <SupportTab userId={user.id} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function UserDetailPage() {
  return (
    <PermissionGate permission="users.view">
      <UserDetail />
    </PermissionGate>
  );
}
