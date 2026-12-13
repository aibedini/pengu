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
import { ROLE_LABELS, ROLE_ORDER } from "@/lib/permissions";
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

const ALL_ROLES: AdminRole[] = ROLE_ORDER;

const ROLE_TONE: Record<AdminRole, string> = {
  SUPER_ADMIN: "text-red-400",
  OPERATIONS_ADMIN: "text-sky-400",
  FINANCE_ADMIN: "text-emerald-400",
  RISK_ADMIN: "text-amber-400",
  CONTENT_ADMIN: "text-violet-400",
  READ_ONLY: "text-muted-foreground",
  GAME_MASTER: "text-orange-400",
  SUPPORT: "text-teal-400",
  MODERATOR: "text-pink-400",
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
      setError("اسم و شناسه لازم است.");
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
      toast.success(`مدیر «${displayName.trim()}» دعوت شد و باید کلید عبورش را ثبت کند.`);
      setDisplayName("");
      setHandle("");
      setRole("READ_ONLY");
      setReason("");
      setOpen(false);
      onProvisioned();
    } catch (err) {
      setError(err instanceof Error ? err.message : "ساخت حساب نشد");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <Button onClick={() => setOpen(true)}>مدیر تازه</Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>ساختن حساب مدیر تازه</DialogTitle>
          <DialogDescription>
            Creates an account in INVITED state. There are no shared passwords — the new admin must
            enroll a passkey (WebAuthn) before first sign-in. The enrollment link is emailed by the
            backend; this action is audited.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="adm-display">اسم نمایشی</Label>
            <Input
              id="adm-display"
              placeholder="مثلاً night.watch"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="adm-handle">شناسه‌ی ورود (انگلیسی)</Label>
            <Input
              id="adm-handle"
              placeholder="مثلاً nightwatch"
              className="font-mono"
              value={handle}
              onChange={(e) => setHandle(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>نقش</Label>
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
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="adm-reason"
              placeholder="چرا این حساب ساخته می‌شود؟ این متن پاک نمی‌شود."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            بی‌خیال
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
            <div className="text-sm font-medium text-amber-400">کد ثبت‌نام ساخته شد</div>
            <Button
              size="sm"
              variant="outline"
              className="gap-1.5"
              onClick={() => {
                void navigator.clipboard.writeText(enrollment.token).then(() =>
                  toast.success("کد کپی شد."),
                );
              }}
            >
              <ClipboardCopy className="size-3.5" />
              کپی
            </Button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            این کد یک‌بارمصرف را فقط به این نفر بدهید: <span className="font-mono">@{enrollment.handle}</span>{" "}
            over a secure channel. It expires {new Date(enrollment.expiresAt).toLocaleString("fa-IR")} or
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
      setError("یک نقش دیگر انتخاب کنید.");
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
      toast.success(`نقش ${account.displayName} شد ${ROLE_LABELS[newRole]}.`);
      setOpen(false);
      setReason("");
      setSecondApprover("");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "نقش عوض نشد");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        عوض کردن نقش
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            Change role — {account.displayName}{" "}
            <span className="font-mono text-xs text-muted-foreground">({account.handle})</span>
          </DialogTitle>
          <DialogDescription>
            نقش فعلی: <span className="font-mono">{ROLE_LABELS[account.role]}</span>. Role changes
            are audited; creating or demoting a SUPER_ADMIN requires a second independent approver.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>نقش تازه</Label>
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
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="rc-reason"
              placeholder="چرا نقش عوض می‌شود؟ این متن پاک نمی‌شود."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          {touchesSuperAdmin ? (
            <div className="space-y-2 rounded-md border border-amber-500/40 bg-amber-500/5 p-3">
              <Label htmlFor="rc-second">
                شناسه‌ی تأییدکننده‌ی دوم <span className="text-red-400">*</span>
              </Label>
              <Input
                id="rc-second"
                placeholder="شناسه‌ی یک مدیر کل فعال دیگر"
                className="font-mono"
                value={secondApprover}
                onChange={(e) => setSecondApprover(e.target.value)}
              />
              <p className="text-xs text-amber-400">
                رسیدن به مدیر کل یا پایین آمدن از آن، تأیید یک مدیر کل دیگر را لازم دارد.
              </p>
            </div>
          ) : null}
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            بی‌خیال
          </Button>
          <Button onClick={submit} disabled={submitting}>
            {submitting ? "Working…" : "عوض کردن نقش"}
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
        title="مدیرها"
        description="فقط برای مدیر کل. هر مدیر با کلید عبور خودش وارد می‌شود و رمز مشترک نداریم. هر تغییری این‌جا ثبت می‌شود."
      >
        <ProvisionDialog onProvisioned={() => void load()} />
      </PageHeader>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="همه‌ی حساب‌ها" value={accounts.length} />
        <StatCard label="فعال" value={active.length} tone="good" />
        <StatCard label="منتظر کلید عبور" value={invited.length} hint="INVITED" tone="warn" />
        <StatCard label="غیرفعال" value={disabled.length} hint="غیرفعال شده" tone={disabled.length ? "bad" : "default"} />
        <StatCard label="ورودهای باز" value={totalSessions} />
      </div>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle className="text-sm">حساب‌ها</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>مدیر</TableHead>
                  <TableHead>نقش</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>کلیدهای عبور</TableHead>
                  <TableHead>آخرین بار</TableHead>
                  <TableHead>ورودهای باز</TableHead>
                  <TableHead className="text-right">کارها</TableHead>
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
                      {a.lastActiveAt ? new Date(a.lastActiveAt).toLocaleString("fa-IR") : "never"}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{a.activeSessions}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {a.status === "ACTIVE" && (
                          <>
                            <RoleChangeDialog account={a} onChanged={() => void load()} />
                            {a.activeSessions > 0 && (
                              <ReasonDialog
                                trigger={<Button size="sm" variant="outline">بیرون کردن از همه‌جا</Button>}
                                title={`بیرون انداختن ${a.displayName} از همه‌ی دستگاه‌ها`}
                                description={`${a.activeSessions} نشست فعال بسته می‌شود. این مدیر می‌تواند دوباره با کلید عبورش وارد شود.`}
                                confirmLabel="بیرون کردن از همه‌جا"
                                destructive
                                onConfirm={async (payload) => {
                                  await revokeAdminSessions(a.adminId, admin, payload);
                                  toast.success(`نشست‌های ${a.displayName} بسته شد.`);
                                  await load();
                                }}
                              />
                            )}
                            <ReasonDialog
                              trigger={<Button size="sm" variant="ghost">غیرفعال کن</Button>}
                              title={`Deactivate ${a.displayName}`}
                              description="حساب غیرفعال می‌شود و از همه‌جا بیرون می‌افتد. بعداً می‌شود دوباره فعالش کرد."
                              confirmLabel="غیرفعال کن"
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
                          <span className="text-xs text-muted-foreground">منتظر ساختن کلید عبور</span>
                        )}
                        {a.status === "DISABLED" && (
                          <ReasonDialog
                            trigger={<Button size="sm" variant="outline">دوباره فعال کن</Button>}
                            title={`Re-enable ${a.displayName}`}
                            description="حساب دوباره فعال می‌شود و مدیر با همان کلید عبور قبلی وارد می‌شود."
                            confirmLabel="دوباره فعال کن"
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


