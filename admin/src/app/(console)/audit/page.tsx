"use client";

import { Fragment, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getAuditLog } from "@/lib/mock/api";
import type { AuditEvent } from "@/lib/types";
import { actionName, dateTime } from "@/lib/fa";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

function AuditLog() {
  const [events, setEvents] = useState<AuditEvent[] | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      void getAuditLog({ q: q.trim() }).then(setEvents);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div>
      <PageHeader
        title="کارنامه‌ی مدیرها"
        description="هر کاری که هر مدیری در پنل کرده اینجا ثبت می‌شود و هیچ‌کس، حتی مدیر کل، نمی‌تواند پاکش کند یا تغییرش دهد."
      />
      <div className="mb-4 relative w-full max-w-md" data-tour="audit-search">
        <Search className="absolute start-2.5 top-2.5 size-4 text-muted-foreground" />
        <Input
          className="ps-8"
          placeholder="جستجو در دلیل، نوع کار، شناسه‌ی بازیکن یا اسم مدیر…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      {!events ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>زمان</TableHead>
                <TableHead>مدیر</TableHead>
                <TableHead>کار</TableHead>
                <TableHead>روی</TableHead>
                <TableHead>دلیل</TableHead>
                <TableHead>پرونده</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {events.map((e) => (
                <Fragment key={e.id}>
                  <TableRow
                    className={e.metadata ? "cursor-pointer" : undefined}
                    onClick={() => e.metadata && setOpen(open === e.id ? null : e.id)}
                  >
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground">{dateTime(e.createdAt)}</TableCell>
                    <TableCell className="font-medium">{e.adminName}</TableCell>
                    <TableCell className="text-sm" title={e.action}>
                      {actionName[e.action] ?? e.action}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {e.targetType}:{e.targetId}
                    </TableCell>
                    <TableCell className="max-w-64 text-xs">{e.reason}</TableCell>
                    <TableCell className="font-mono text-xs">{e.reference ?? "—"}</TableCell>
                  </TableRow>
                  {open === e.id && e.metadata ? (
                    <TableRow>
                      <TableCell colSpan={6} className="bg-muted/30">
                        <pre className="ltr max-h-64 overflow-auto whitespace-pre-wrap text-[11px]">
                          {JSON.stringify(e.metadata, null, 2)}
                        </pre>
                        <div className="mt-1 text-[10px] text-muted-foreground ltr">request: {e.requestId}</div>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </Fragment>
              ))}
              {!events.length && (
                <TableRow>
                  <TableCell colSpan={6} className="h-20 text-center text-muted-foreground">
                    {q ? "چیزی با این جستجو پیدا نشد." : "هنوز کاری ثبت نشده."}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}

export default function AuditPage() {
  return (
    <PermissionGate permission="audit.view">
      <AuditLog />
    </PermissionGate>
  );
}
