"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { ClipboardCopy } from "lucide-react";
import {
  changeAdminRole,
  deactivateAdmin,
  getAdminAccounts,
  provisionAdmin,
  reactivateAdmin,
  revokeAdminSessions,
} from "@/lib/mock/api-ext";
import type { AdminAccount, ProvisionAdminRequest, RoleChangeRequest } from "@/lib/types-ext";
import type { AdminRole } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/permissions";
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const ALL_ROLES: AdminRole[] = [
  "SUPER_ADMIN",
  "OPERATIONS_ADMIN",
  "FINANCE_ADMIN",
  "RISK_ADMIN",
  "CONTENT_ADMIN",
  "READ_ONLY",
];

const ROLE_TONE: Record<AdminRole, string> = {
  SUPER_ADMIN: "text-red-400",
  OPERATIONS_ADMIN: "text-sky-400",
  FINANCE_ADMIN: "text-emerald-400",
  RISK_ADMIN: "text-amber-400",
  CONTENT_ADMIN: "text-violet-400",
  READ_ONLY: "text-muted-foreground",
};

function ProvisionDialog({ onProvisioned }: { onProvisioned: () => void }) {
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [role, setRole] = useState<AdminRole>("READ_ONLY");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [enrollment, setEnrollment] = useState<{
    handle: string;
    token: string;
    expiresAt: string;
  } | null>(null);

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const submit = async () => {
    setError(null);
    if (!displayName.trim() || !handle.trim()) {
      setError("Display name and handle are required.");
      return;
    }
    if (reason.trim().length < 10) {
      setError("Reason is required (min 10 characters) — it is written to the audit log.");
      return;
    }
    setSubmitting(true);
    try {
      const payload: ProvisionAdminRequest = { displayName, handle, role, reason: reason.trim() };
      const res = await provisionAdmin(payload, admin);
      setEnrollment({
        handle: handle.trim().toLowerCase(),
        token: res.enrollmentToken,
        expiresAt: res.enrollmentExpiresAt,
      });
      toast.success(`Admin "${displayName.trim()}" invited — awaiting passkey enrollment.`);
      setDisplayName("");
      setHandle("");
      setRole("READ_ONLY");
      setReason("");
      setOpen(false);
      onProvisioned();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provisioning failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <Button onClick={() => setOpen(true)}>Provision admin</Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Provision admin account</DialogTitle>
          <DialogDescription>
            Creates an account in INVITED state. There are no shared passwords — the new admin must
            enroll a passkey (WebAuthn) before first sign-in. The enrollment link is emailed by the
            backend; this action is audited.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="adm-display">Display name</Label>
            <Input
              id="adm-display"
              placeholder="e.g. night.watch"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="adm-handle">Handle (login identifier)</Label>
            <Input
              id="adm-handle"
              placeholder="e.g. nightwatch"
              className="font-mono"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as AdminRole)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ALL_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="adm-reason">
              Reason <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="adm-reason"
              placeholder="Why is this account being provisioned? Recorded in the immutable audit log."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "Working…" : "Provision"}
          </Button>
        </DialogFooter>
      </DialogContent>
      </Dialog>

      {enrollment ? (
        <div className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/5 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="text-sm font-medium text-amber-400">Enrollment token issued</div>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => {
                void navigator.clipboard.writeText(enrollment.token).then(() =>
                  toast.success("Enrollment token copied."),
                );
              }}
            >
              <ClipboardCopy className="size-3.5" />
              Copy
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Share this one-time token with <span className="font-mono">@{enrollment.handle}</span>{" "}
            over a secure channel. It expires {new Date(enrollment.expiresAt).toLocaleString()} or
            once used — send it together with the enrollment link (not in the same email).
          </p>
          <code className="mt-2 block overflow-x-auto rounded bg-background/60 p-2 font-mono text-xs">
            {enrollment.token}
          </code>
        </div>
      ) : null}
    </>
  );
}

function RoleChangeDialog({
  account,
  onChanged,
}: {
  account: AdminAccount;
  onChanged: () => void;
}) {
  const { session } = useSession();
  const [open, setOpen] = useState(false);
  const [newRole, setNewRole] = useState<AdminRole>(account.role);
  const [reason, setReason] = useState("");
  const [secondApprover, setSecondApprover] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };
  const touchesSuperAdmin = newRole === "SUPER_ADMIN" || account.role === "SUPER_ADMIN";

  const submit = async () => {
    setError(null);
    if (newRole === account.role) {
      setError("Select a different role.");
      return;
    }
    if (reason.trim().length < 10) {
      setError("Reason is required (min 10 characters) — it is written to the audit log.");
      return;
    }
    if (touchesSuperAdmin && !secondApprover.trim()) {
      setError("SUPER_ADMIN role changes require a second approver (dual approval).");
      return;
    }
    setSubmitting(true);
    try {
      const payload: RoleChangeRequest = {
        newRole,
        reason: reason.trim(),
        secondApproverHandle: touchesSuperAdmin ? secondApprover.trim() : undefined,
      };
      await changeAdminRole(account.adminId, newRole, admin, payload);
      toast.success(`Role for ${account.displayName} changed to ${ROLE_LABELS[newRole]}.`);
      setOpen(false);
      setReason("");
      setSecondApprover("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Role change failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        Change role
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Change role — {account.displayName}{" "}
            <span className="font-mono text-xs text-muted-foreground">({account.handle})</span>
          </DialogTitle>
          <DialogDescription>
            Current role: <span className="font-mono">{ROLE_LABELS[account.role]}</span>. Role changes
            are audited; creating or demoting a SUPER_ADMIN requires a second independent approver.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>New role</Label>
            <Select value={newRole} onValueChange={(v) => setNewRole(v as AdminRole)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ALL_ROLES.map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rc-reason">
              Reason <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="rc-reason"
              placeholder="Why is this role change necessary? Recorded in the immutable audit log."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {touchesSuperAdmin ? (
            <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
              <Label htmlFor="rc-second">
                Second approver handle <span className="text-red-400">*</span>
              </Label>
              <Input
                id="rc-second"
                placeholder="e.g. ops (an independent ACTIVE admin)"
                className="font-mono"
                value={secondApprover}
                onChange={(e) => setSecondApprover(e.target.value)}
              />
              <p className="text-xs text-amber-400">
                Dual approval required: an independent admin must confirm this SUPER_ADMIN escalation
                or demotion.
              </p>
            </div>
          ) : null}
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "Working…" : "Change role"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Admins() {
  const { session } = useSession();
  const [accounts, setAccounts] = useState<AdminAccount[] | null>(null);

  const load = useCallback(async () => {
    setAccounts(await getAdminAccounts());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!accounts || !session) {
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
  const active = accounts.filter((a) => a.status === "ACTIVE");
  const invited = accounts.filter((a) => a.status === "INVITED");
  const disabled = accounts.filter((a) => a.status === "DISABLED");
  const totalSessions = accounts.reduce((sum, a) => sum + a.activeSessions, 0);

  return (
    <div>
      <PageHeader
        title="Admin Accounts"
        description="Super Admin only. Accounts use passkeys (WebAuthn) — never shared passwords. Every mutation here is written to the immutable audit log."
      >
        <ProvisionDialog onProvisioned={() => void load()} />
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="Total accounts" value={accounts.length} />
        <StatCard label="Active" value={active.length} tone="good" />
        <StatCard label="Awaiting passkey" value={invited.length} hint="INVITED" tone="warn" />
        <StatCard label="Disabled" value={disabled.length} hint="deactivated" tone={disabled.length ? "bad" : "default"} />
        <StatCard label="Active sessions" value={totalSessions} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">Accounts</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Admin</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Passkeys</TableHead>
                  <TableHead>Last active</TableHead>
                  <TableHead>Sessions</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.map((a) => (
                  <TableRow key={a.adminId}>
                    <TableCell>
                      <div className="font-medium">{a.displayName}</div>
                      <div className="font-mono text-xs text-muted-foreground">@{a.handle}</div>
                    </TableCell>
                    <TableCell className={ROLE_TONE[a.role]}>
                      <span className="font-mono text-xs font-medium">{ROLE_LABELS[a.role]}</span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge value={a.status} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {a.passkeyEnrolled ? `${a.passkeyCount} enrolled` : "—"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {a.lastActiveAt ? new Date(a.lastActiveAt).toLocaleString() : "never"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{a.activeSessions}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {a.status === "ACTIVE" && (
                          <>
                            <RoleChangeDialog account={a} onChanged={() => void load()} />
                            {a.activeSessions > 0 && (
                              <ReasonDialog
                                trigger={<Button size="sm" variant="outline">Revoke sessions</Button>}
                                title={`Revoke all sessions for ${a.displayName}`}
                                description={`Forces sign-out of ${a.activeSessions} active session(s) on the next request. The admin can sign in again with their passkey.`}
                                confirmLabel="Revoke sessions"
                                destructive
                                onConfirm={async (payload) => {
                                  await revokeAdminSessions(a.adminId, admin, payload);
                                  toast.success(`Sessions revoked for ${a.displayName}.`);
                                  await load();
                                }}
                              />
                            )}
                            <ReasonDialog
                              trigger={<Button size="sm" variant="ghost">Deactivate</Button>}
                              title={`Deactivate ${a.displayName}`}
                              description="Disables the account and revokes all sessions. The account can be re-enabled later; every change is audited."
                              confirmLabel="Deactivate"
                              destructive
                              onConfirm={async (payload) => {
                                await deactivateAdmin(a.adminId, admin, payload);
                                toast.success(`${a.displayName} deactivated.`);
                                await load();
                              }}
                            />
                          </>
                        )}
                        {a.status === "INVITED" && (
                          <span className="text-xs text-muted-foreground">awaiting passkey</span>
                        )}
                        {a.status === "DISABLED" && (
                          <ReasonDialog
                            trigger={<Button size="sm" variant="outline">Re-enable</Button>}
                            title={`Re-enable ${a.displayName}`}
                            description="Restores the account to ACTIVE. The admin signs in with their existing passkey."
                            confirmLabel="Re-enable"
                            onConfirm={async (payload) => {
                              await reactivateAdmin(a.adminId, admin, payload);
                              toast.success(`${a.displayName} re-enabled.`);
                              await load();
                            }}
                          />
                        )}
                      </div>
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

export default function AdminsPage() {
  return (
    <PermissionGate permission="admins.manage">
      <Admins />
    </PermissionGate>
  );
}


