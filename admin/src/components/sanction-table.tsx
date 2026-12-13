"use client";

import Link from "next/link";
import { toast } from "sonner";
import { liftSanction, type Sanction } from "@/lib/game-api";
import { dateTime, relative } from "@/lib/fa";
import { useSession } from "@/lib/session";
import { ReasonDialog } from "@/components/reason-dialog";
import { StatusBadge } from "@/components/status-badge";
import { Empty } from "@/components/async";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function SanctionTable({ items, onChanged, showPlayer = true }: { items: Sanction[]; onChanged: () => void; showPlayer?: boolean }) {
  const { can } = useSession();
  if (!items.length) return <Empty>هیچ تنبیهی این‌جا نیست. چه خوب!</Empty>;
  return (
    <Table data-tour="sanctions-table">
      <TableHeader>
        <TableRow>
          {showPlayer ? <TableHead>بازیکن</TableHead> : null}
          <TableHead>نوع</TableHead>
          <TableHead>دلیل</TableHead>
          <TableHead>به دست</TableHead>
          <TableHead>از</TableHead>
          <TableHead>تا</TableHead>
          <TableHead>وضعیت</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {items.map((s) => {
          const mayLift = s.kind === "BAN" ? can("sanctions.ban") : can("sanctions.mute");
          return (
            <TableRow key={s.id}>
              {showPlayer ? (
                <TableCell>
                  <Link className="font-medium hover:underline" href={`/players/${s.userId}`}>
                    {s.username}
                  </Link>
                </TableCell>
              ) : null}
              <TableCell><StatusBadge value={s.kind} /></TableCell>
              <TableCell className="max-w-xs text-xs">
                {s.reason}
                {s.publicNote ? <div className="text-muted-foreground">به بازیکن: «{s.publicNote}»</div> : null}
                {s.liftReason ? <div className="text-emerald-300/80">برداشته شد چون: {s.liftReason}</div> : null}
              </TableCell>
              <TableCell className="text-xs">{s.adminName}{s.liftedBy ? <div className="text-muted-foreground">برداشت: {s.liftedBy}</div> : null}</TableCell>
              <TableCell className="text-xs text-muted-foreground">{dateTime(s.createdAt)}</TableCell>
              <TableCell className="text-xs">{s.until ? (s.active ? relative(s.until) : dateTime(s.until)) : "همیشگی"}</TableCell>
              <TableCell><StatusBadge value={s.active ? "ACTIVE" : s.liftedAt ? "LIFTED" : "EXPIRED"} /></TableCell>
              <TableCell className="text-end">
                {s.active && mayLift ? (
                  <ReasonDialog
                    trigger={<Button size="xs" variant="outline">بردار</Button>}
                    title={`برداشتن ${s.kind === "BAN" ? "بن" : "سکوت"} ${s.username}`}
                    description="مثلاً بازیکن عذرخواهی کرده یا تنبیه اشتباه بوده."
                    consequence={s.kind === "BAN" ? "بازیکن همین الان می‌تواند دوباره وارد شود و از امشب در مبارزه هست." : "بازیکن همین الان می‌تواند دوباره پیام بفرستد."}
                    confirmLabel="بردار"
                    onConfirm={async (p) => {
                      await liftSanction(s.id, p);
                      toast.success("برداشته شد");
                      onChanged();
                    }}
                  />
                ) : null}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

