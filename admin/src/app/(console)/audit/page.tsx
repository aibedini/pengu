"use client";

import { useEffect, useState } from "react";
import { getAuditLog } from "@/lib/mock/api";
import type { AuditEvent } from "@/lib/types";
import { PageHeader } from "@/components/page-header";
import { PermissionGate } from "@/components/permission-gate";
import { Skeleton } from "@/components/ui/skeleton";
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

  useEffect(() => {
    void getAuditLog().then(setEvents);
  }, []);

  if (!events) return <Skeleton className="h-96" />;

  return (
    <div>
      <PageHeader
        title="Audit Log"
        description="Append-only. Entries cannot be modified or deleted through this UI. Includes actions performed in this mock session."
      />
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Time</TableHead>
              <TableHead>Admin</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Target</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Reference</TableHead>
              <TableHead>Request</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {events.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="whitespace-nowrap text-xs text-muted-foreground">
                  {new Date(e.createdAt).toLocaleString()}
                </TableCell>
                <TableCell className="font-medium">{e.adminName}</TableCell>
                <TableCell className="font-mono text-xs">{e.action}</TableCell>
                <TableCell className="font-mono text-xs text-muted-foreground">
                  {e.targetType}:{e.targetId}
                </TableCell>
                <TableCell className="max-w-64 text-xs">{e.reason}</TableCell>
                <TableCell className="font-mono text-xs">{e.reference ?? "—"}</TableCell>
                <TableCell className="font-mono text-[10px] text-muted-foreground">{e.requestId}</TableCell>
              </TableRow>
            ))}
            {!events.length && (
              <TableRow>
                <TableCell colSpan={7} className="h-20 text-center text-muted-foreground">
                  No audit events yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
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
