"use client";

import { Check, Minus } from "lucide-react";
import { getRoleMatrix } from "@/lib/game-api";
import { PERMISSION_GROUPS, PERMISSION_LABELS, ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_ORDER, type Permission } from "@/lib/permissions";
import { useSession } from "@/lib/session";
import { num } from "@/lib/fa";
import type { AdminRole } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { ErrorBox, Explain, Loading, useAsync } from "@/components/async";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function RolesPage() {
  const { session } = useSession();
  const matrix = useAsync(getRoleMatrix, []);
  const has = (role: AdminRole, p: Permission) => matrix.data?.roles.find((r) => r.role === role)?.permissions.includes(p) ?? false;
  const count = (role: AdminRole) => matrix.data?.roles.find((r) => r.role === role)?.permissions.length ?? 0;

  return (
    <div>
      <PageHeader title="سطح‌های دسترسی" description="هر مدیر یک نقش دارد و هر نقش یک دسته کار. این جدول مستقیم از سرور می‌آید." />
      <Explain>
        قانون ساده: به هر کس کمترین دسترسی‌ای را بدهید که کارش راه بیفتد. نقش را مدیر کل از صفحه‌ی «مدیرها» عوض می‌کند؛ رسیدن به
        «مدیر کل» تأیید یک مدیر کل دیگر را هم می‌خواهد. به سکه (پول واقعی) فقط «مدیر مالی» و «مدیر کل» دست می‌زنند.
      </Explain>

      <div data-tour="roles-cards" className="mb-6 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ROLE_ORDER.map((role) => (
          <Card key={role} className={session?.role === role ? "border-sky-500/50" : undefined}>
            <CardContent className="space-y-1.5 py-4">
              <div className="flex items-center justify-between">
                <div className="font-semibold">{ROLE_LABELS[role]}</div>
                <div className="flex items-center gap-2">
                  {session?.role === role ? <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] text-sky-300">نقش شما</span> : null}
                  {matrix.data ? <span className="text-[11px] text-muted-foreground">{num(count(role))} دسترسی</span> : null}
                </div>
              </div>
              <p className="text-sm leading-7 text-muted-foreground">{ROLE_DESCRIPTIONS[role]}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {matrix.error ? <ErrorBox message={matrix.error} onRetry={matrix.reload} /> : null}
      {!matrix.data ? (
        <Loading />
      ) : (
        <div data-tour="roles-matrix" className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-56">کار</TableHead>
                {ROLE_ORDER.map((role) => (
                  <TableHead key={role} className="text-center text-xs">
                    {ROLE_LABELS[role]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {PERMISSION_GROUPS.map((g) => [
                <TableRow key={g.title} className="bg-muted/40 hover:bg-muted/40">
                  <TableCell colSpan={ROLE_ORDER.length + 1} className="text-xs font-semibold">
                    {g.title}
                  </TableCell>
                </TableRow>,
                ...g.items.map((p) => (
                  <TableRow key={p}>
                    <TableCell className="text-sm">{PERMISSION_LABELS[p]}</TableCell>
                    {ROLE_ORDER.map((role) => (
                      <TableCell key={role} className="text-center">
                        {has(role, p) ? <Check className="mx-auto size-4 text-emerald-400" /> : <Minus className="mx-auto size-3 text-muted-foreground/30" />}
                      </TableCell>
                    ))}
                  </TableRow>
                )),
              ])}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
