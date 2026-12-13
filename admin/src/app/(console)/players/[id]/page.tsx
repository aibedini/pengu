"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowRight, Lock } from "lucide-react";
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
import { GameTab } from "./game-tab";
import { SanctionsTab } from "./sanctions-tab";
import { dateOnly, dateTime, num } from "@/lib/fa";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-sm tabular-nums">{children}</div>
    </div>
  );
}

function SensitiveField({ label, value }: { label: string; value: string | null }) {
  const { can } = useSession();
  if (!can("users.view_sensitive")) {
    return (
      <div>
        <div className="text-[11px] text-muted-foreground">{label}</div>
        <div className="mt-0.5 flex items-center gap-1 text-sm text-muted-foreground">
          <Lock className="size-3" /> برای نقش شما بسته است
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
          trigger={<Button size="sm">دعوت کن</Button>}
          title={`دعوت ${user.username}`}
          description="یک دعوت‌نامه‌ی ۴۸ ساعته برایش می‌رود."
          consequence="اگر ظرفیت بازیکن فعال پر نباشد، می‌تواند وارد بازی شود."
          confirmLabel="بفرست"
          onConfirm={run(inviteUser, "دعوت‌نامه رفت")}
        />
      )}
      {user.status === "INVITED" && can("users.cancel_invite") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="outline">پس گرفتن دعوت</Button>}
          title={`پس گرفتن دعوت ${user.username}`}
          description="دعوت‌نامه باطل می‌شود و بازیکن به صف انتظار برمی‌گردد."
          confirmLabel="پس بگیر"
          onConfirm={run(cancelInvite, "دعوت پس گرفته شد")}
        />
      )}
      {user.status === "ACTIVE" && can("users.suspend") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="destructive">تعلیق حساب</Button>}
          title={`تعلیق حساب ${user.username}`}
          description="برای پرونده‌های امنیتی و مالی. برای بدرفتاری در بازی، از «تنبیه‌ها» بن یا سکوت بدهید."
          consequence="حساب از چرخه‌ی بازیکن‌های فعال بیرون می‌رود. موجودی و تاریخچه دست نمی‌خورد."
          confirmLabel="معلق کن"
          destructive
          onConfirm={run(suspendUser, "حساب معلق شد")}
        />
      )}
      {user.status === "SUSPENDED" && can("users.unsuspend") && (
        <ReasonDialog
          trigger={<Button size="sm" variant="outline">برداشتن تعلیق</Button>}
          title={`برداشتن تعلیق ${user.username}`}
          description="دسترسی عادی برمی‌گردد. تعلیق در کارنامه می‌ماند."
          confirmLabel="بردار"
          onConfirm={run(unsuspendUser, "تعلیق برداشته شد")}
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
      setError(e instanceof Error ? e.message : "پرونده باز نشد");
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
      <Button variant="ghost" size="sm" className="mb-3 -ms-2 gap-1.5 text-muted-foreground" onClick={() => router.push("/players")}>
        <ArrowRight className="size-3.5" /> بازیکن‌ها
      </Button>
      <PageHeader
        title={user.username}
        description={`${user.id}، عضو از ${dateOnly(user.joinedAt)}`}
      >
        <StatusBadge value={user.status} className="text-xs" />
        <GrantDialog userId={user.id} username={user.username} />
        <UserActions user={user} onChanged={load} />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">حساب</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="وضعیت"><StatusBadge value={user.status} /></Field>
            <Field label="سطح">{num(user.level)}</Field>
            <Field label="فعال شده">{dateOnly(user.activatedAt)}</Field>
            <Field label="آخرین بار">{dateTime(user.lastActiveAt)}</Field>
            <SensitiveField label="ایمیل" value={user.email} />
            <SensitiveField label="کیف پول" value={user.walletAddress ? `${user.walletAddress.slice(0, 10)}…` : null} />
            <Field label="کد معرف">{user.referralCode}</Field>
            <Field label="معرفی‌شده توسط">{user.referredBy ?? "—"}</Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">پیشرفت</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="امتیاز رتبه">{num(user.rating)}</Field>
            <Field label="قدرت مبارزه">{num(user.combatRating)}</Field>
            <Field label="مبارزه‌ها">{num(user.fightHistory.length)}</Field>
            <Field label="درصد برد">
              {user.fightHistory.length
                ? `${Math.round((user.fightHistory.filter((f) => f.result === "WIN").length / user.fightHistory.length) * 100)}%`
                : "—"}
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">سکه و ریسک</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3">
            <Field label="سکه‌ی نقد">{num(user.cashCoins)}</Field>
            <Field label="سکه‌ی هدیه">{num(user.voucherCoins)}</Field>
            <Field label="امتیاز ریسک">
              <span className={user.riskScore > 60 ? "text-red-400" : user.riskScore > 30 ? "text-amber-400" : ""}>
                {user.riskScore}/100
              </span>
            </Field>
            <Field label="نشانه‌های مشکوک">{user.riskReasonCodes.length ? num(user.riskReasonCodes.length) : "هیچ"}</Field>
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

      <Tabs defaultValue={can("game.view") ? "game" : "fights"} className="mt-6">
        <TabsList data-tour="player-tabs">
          {can("game.view") && <TabsTrigger value="game">بازی</TabsTrigger>}
          {can("sanctions.view") && <TabsTrigger value="sanctions" data-tour="player-sanctions">تنبیه‌ها</TabsTrigger>}
          <TabsTrigger value="fights">مبارزه‌ها ({num(user.fightHistory.length)})</TabsTrigger>
          {can("penguins.view") && <TabsTrigger value="penguin">پنگوئن</TabsTrigger>}
          {can("inventory.view") && <TabsTrigger value="inventory">کوله‌پشتی</TabsTrigger>}
          <TabsTrigger value="deposits" disabled={!can("users.view_sensitive")}>
            واریزها ({num(user.depositHistory.length)})
          </TabsTrigger>
          <TabsTrigger value="withdrawals" disabled={!can("users.view_sensitive")}>
            برداشت‌ها ({num(user.withdrawalHistory.length)})
          </TabsTrigger>
          <TabsTrigger value="support">پشتیبانی</TabsTrigger>
        </TabsList>

        {can("game.view") && (
          <TabsContent value="game" className="mt-4">
            <GameTab userId={user.id} onRenamed={load} />
          </TabsContent>
        )}
        {can("sanctions.view") && (
          <TabsContent value="sanctions" className="mt-4">
            <SanctionsTab userId={user.id} username={user.username} />
          </TabsContent>
        )}

        <TabsContent value="fights" className="mt-4">
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>تاریخ</TableHead>
                  <TableHead>حریف</TableHead>
                  <TableHead>نتیجه</TableHead>
                  <TableHead>شرط</TableHead>
                  <TableHead>تغییر رتبه</TableHead>
                  <TableHead>نسخه</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.fightHistory.map((f) => (
                  <TableRow key={f.id}>
                    <TableCell className="text-xs text-muted-foreground">{dateTime(f.foughtAt)}</TableCell>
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
                  <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">هنوز مبارزه‌ای نکرده.</TableCell></TableRow>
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
                  <TableHead>تاریخ</TableHead>
                  <TableHead>مبلغ</TableHead>
                  <TableHead>توکن</TableHead>
                  <TableHead>شبکه</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>هش تراکنش</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.depositHistory.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="text-xs text-muted-foreground">{dateTime(d.createdAt)}</TableCell>
                    <TableCell className="font-mono tabular-nums">{d.amount} {d.token}</TableCell>
                    <TableCell>{d.token}</TableCell>
                    <TableCell>{d.network}</TableCell>
                    <TableCell><StatusBadge value={d.status} /></TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">{d.txHash.slice(0, 14)}…</TableCell>
                  </TableRow>
                ))}
                {!user.depositHistory.length && (
                  <TableRow><TableCell colSpan={6} className="h-20 text-center text-muted-foreground">واریزی نداشته.</TableCell></TableRow>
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
                  <TableHead>درخواست</TableHead>
                  <TableHead>مبلغ</TableHead>
                  <TableHead>کارمزد</TableHead>
                  <TableHead>خالص</TableHead>
                  <TableHead>وضعیت</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {user.withdrawalHistory.map((w) => (
                  <TableRow key={w.id}>
                    <TableCell className="text-xs text-muted-foreground">{dateTime(w.requestedAt)}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.amount}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.fee}</TableCell>
                    <TableCell className="font-mono tabular-nums">{w.netAmount}</TableCell>
                    <TableCell><StatusBadge value={w.status} /></TableCell>
                  </TableRow>
                ))}
                {!user.withdrawalHistory.length && (
                  <TableRow><TableCell colSpan={5} className="h-20 text-center text-muted-foreground">برداشتی نداشته.</TableCell></TableRow>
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
