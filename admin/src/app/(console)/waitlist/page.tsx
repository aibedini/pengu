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
        title="لیست انتظار"
        description={`دعوت‌نامه‌ها بعد از ${data.inviteExpiryHours} ساعت باطل می‌شوند. ظرفیت را سرور کنترل می‌کند و بالا بردنش یک تغییر تنظیمات جداست که ثبت می‌شود.`}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatCard label="همه‌ی منتظرها" value={data.totalWaiting.toLocaleString("fa-IR")} />
        <StatCard
          label="قدیمی‌ترین ثبت‌نام"
          value={data.oldestSignupAt ? new Date(data.oldestSignupAt).toLocaleDateString("fa-IR") : "—"}
        />
        <StatCard label="دعوت‌های ممکن" value={uncapped ? "Unlimited" : data.invitationsAvailable.toLocaleString("fa-IR")} />
        <StatCard label="بازیکن‌های فعال" value={data.activePlayerCount.toLocaleString("fa-IR")} hint={uncapped ? "no cap" : `${capacityPct}% of cap`} />
        <StatCard label="ظرفیت" value={uncapped ? "بدون سقف" : data.maxActivePlayers.toLocaleString("fa-IR")} hint="MAX_ACTIVE_PLAYERS" />
      </div>

      {can("waitlist.invite") && (
        <Card className="mt-4">
          <CardHeader>
            <CardTitle className="text-sm">دعوت از صف</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {BATCH_SIZES.map((size) => (
              <ReasonDialog
                key={size}
                trigger={<Button variant="outline">Invite next {size}</Button>}
                title={`دعوت از ${size} نفر بعدی صف`}
                description={`دعوت‌ها به ترتیب ثبت‌نام می‌روند، حداکثر ${data.invitationsAvailable} جای خالی، و ${data.inviteExpiryHours} ساعت اعتبار دارند.`}
                confirmLabel={`Invite ${size}`}
                onConfirm={async (payload) => {
                  const res = await inviteWaitlistBatch(size, admin, payload);
                  toast.success(
                    `Invited ${res.invited} player${res.invited === 1 ? "" : "s"}` +
                      (res.skipped > 0 ? `، ${res.skipped} نفر جا نشد (ظرفیت پر)` : ""),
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
          <CardTitle className="text-sm">نوبت</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">#</TableHead>
                  <TableHead>اسم بازیکن</TableHead>
                  <TableHead>ثبت‌نام</TableHead>
                  <TableHead>معرف</TableHead>
                  <TableHead>وضعیت</TableHead>
                  <TableHead>انقضای دعوت</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.entries.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="font-mono text-xs text-muted-foreground">{entry.position}</TableCell>
                    <TableCell className="font-medium">{entry.username}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {new Date(entry.signedUpAt).toLocaleDateString("fa-IR")}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{entry.referralCode ?? "—"}</TableCell>
                    <TableCell><StatusBadge value={entry.status} /></TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {entry.inviteExpiresAt ? new Date(entry.inviteExpiresAt).toLocaleString("fa-IR") : "—"}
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
