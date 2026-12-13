"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, Controller } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { approveWithdrawal, getWithdrawalQueue, rejectWithdrawal } from "@/lib/mock/api-ext";
import type { WithdrawalQueueItem, WithdrawalRejectReason } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { ReasonDialog } from "@/components/reason-dialog";
import { PermissionGate } from "@/components/permission-gate";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const REJECT_REASONS: WithdrawalRejectReason[] = [
  "INVALID_ADDRESS",
  "RISK_REVIEW",
  "ACCOUNT_RESTRICTED",
  "DUPLICATE_REQUEST",
  "COMPLIANCE_REVIEW",
];

function riskClass(score: number) {
  return score > 60 ? "text-red-400" : score > 30 ? "text-amber-400" : "";
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-mono text-sm tabular-nums">{children}</div>
    </div>
  );
}

const columns: ColumnDef<WithdrawalQueueItem, unknown>[] = [
  { accessorKey: "username", header: "اسم بازیکن", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    accessorKey: "amount",
    header: "مبلغ",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString("fa-IR")}</span>,
  },
  { accessorKey: "fee", header: "کارمزد", cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue())}</span> },
  {
    accessorKey: "netAmount",
    header: "خالص",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString("fa-IR")}</span>,
  },
  {
    accessorKey: "walletAddress",
    header: "کیف پول",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs text-muted-foreground">{String(getValue()).slice(0, 10)}…</span>
    ),
  },
  {
    accessorKey: "accountAgeDays",
    header: "عمر حساب (روز)",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue())}</span>,
  },
  {
    accessorKey: "depositTotal",
    header: "واریزها",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString("fa-IR")}</span>,
  },
  {
    accessorKey: "winLossNet",
    header: "برد/باخت",
    cell: ({ getValue }) => {
      const v = Number(getValue());
      return (
        <span className={`font-mono tabular-nums ${v > 0 ? "text-emerald-400" : v < 0 ? "text-red-400" : ""}`}>
          {v > 0 ? `+${v}` : v}
        </span>
      );
    },
  },
  {
    accessorKey: "riskScore",
    header: "ریسک",
    cell: ({ getValue }) => {
      const score = Number(getValue());
      return <span className={`font-mono tabular-nums ${riskClass(score)}`}>{score}</span>;
    },
  },
  { accessorKey: "status", header: "وضعیت", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    id: "approvals",
    header: "تأییدها",
    cell: ({ row }) => (
      <span className="font-mono tabular-nums">
        {row.original.approvals.length}/{row.original.requiredApprovals}
      </span>
    ),
  },
];

const rejectSchema = z.object({
  reasonCode: z.enum(REJECT_REASONS),
  reason: z.string().trim().min(10, "Reason is required (min 10 characters) — it is written to the immutable audit log."),
});

type RejectValues = z.infer<typeof rejectSchema>;

function RejectDialog({
  item,
  open,
  onOpenChange,
  onDone,
}: {
  item: WithdrawalQueueItem;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const { session } = useSession();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    control,
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<RejectValues>({
    resolver: zodResolver(rejectSchema),
    defaultValues: { reasonCode: "RISK_REVIEW" },
  });

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await rejectWithdrawal(item.id, values.reasonCode, admin, { reason: values.reason });
      toast.success(`برداشت ${item.id} رد شد و سکه‌های کنارگذاشته آزاد شد`);
      reset();
      onOpenChange(false);
      onDone();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "رد کردن نشد");
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject withdrawal {item.id}</DialogTitle>
          <DialogDescription>
            با رد کردن، سکه‌های کنار گذاشته به حساب بازیکن برمی‌گردد.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label>
              علت <span className="text-red-400">*</span>
            </Label>
            <Controller
              control={control}
              name="reasonCode"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {REJECT_REASONS.map((code) => (
                      <SelectItem key={code} value={code} className="font-mono text-xs">
                        {code}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="reject-reason">
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="reject-reason"
              placeholder="چرا این برداشت رد می‌شود؟ مدیرهای مالی و امنیت می‌بینند."
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-400">{errors.reason.message}</p> : null}
          </div>
          {serverError ? <p className="text-xs text-red-400">{serverError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              بی‌خیال
            </Button>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? "Rejecting…" : "رد برداشت"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReviewDialog({
  item,
  onClose,
  onChanged,
}: {
  item: WithdrawalQueueItem | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const { session, can } = useSession();
  const [rejectOpen, setRejectOpen] = useState(false);

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };
  const actionable = !!item && (item.status === "REQUESTED" || item.status === "PENDING_REVIEW");

  return (
    <Dialog open={!!item} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        {item && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                Withdrawal {item.id} <StatusBadge value={item.status} />
              </DialogTitle>
              <DialogDescription>
                درخواست {item.username}، {new Date(item.requestedAt).toLocaleString("fa-IR")}
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Field label="مبلغ">{item.amount.toLocaleString("fa-IR")} CASH</Field>
              <Field label="کارمزد">{item.fee}</Field>
              <Field label="پرداخت خالص">{item.netAmount.toLocaleString("fa-IR")}</Field>
              <Field label="شناسه‌ی بازیکن">{item.userId}</Field>
              <Field label="تأییدها">
                {item.approvals.length}/{item.requiredApprovals}
              </Field>
              <Field label="کیف پول">
                <span className="break-all text-xs">{item.walletAddress}</span>
              </Field>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                وضعیت اخیر بازیکن
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Field label="عمر حساب">{item.accountAgeDays} days</Field>
                <Field label="جمع واریزها">{item.depositTotal.toLocaleString("fa-IR")}</Field>
                <Field label="خالص برد و باخت">
                  <span className={item.winLossNet > 0 ? "text-emerald-400" : item.winLossNet < 0 ? "text-red-400" : ""}>
                    {item.winLossNet > 0 ? `+${item.winLossNet}` : item.winLossNet}
                  </span>
                </Field>
                <Field label="امتیاز ریسک">
                  <span className={riskClass(item.riskScore)}>{item.riskScore}/100</span>
                </Field>
              </div>
            </div>

            {item.approvals.length > 0 && (
              <div>
                <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  تأییدهای ثبت‌شده
                </div>
                <div className="space-y-1">
                  {item.approvals.map((a) => (
                    <div key={`${a.adminName}-${a.at}`} className="font-mono text-xs text-muted-foreground">
                      {a.adminName}، {new Date(a.at).toLocaleString("fa-IR")}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                بستن
              </Button>
              {actionable && can("withdrawals.approve") && (
                <>
                  <Button variant="destructive" onClick={() => setRejectOpen(true)}>
                    رد کن
                  </Button>
                  <ReasonDialog
                    trigger={<Button>تأیید کن</Button>}
                    title={`تأیید برداشت ${item.id}`}
                    description={`تأیید شما برای پرداخت ${item.netAmount} به ${item.username} ثبت می‌شود. قانون دو نفره برقرار است: یک مدیر نمی‌تواند دو بار تأیید کند.`}
                    confirmLabel="ثبت تأیید"
                    onConfirm={async (payload) => {
                      await approveWithdrawal(item.id, admin, payload);
                      toast.success(`تأیید برداشت ${item.id} ثبت شد`);
                      onClose();
                      onChanged();
                    }}
                  />
                </>
              )}
            </DialogFooter>

            <RejectDialog
              item={item}
              open={rejectOpen}
              onOpenChange={setRejectOpen}
              onDone={() => {
                onClose();
                onChanged();
              }}
            />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Withdrawals() {
  const [queue, setQueue] = useState<WithdrawalQueueItem[] | null>(null);
  const [selected, setSelected] = useState<WithdrawalQueueItem | null>(null);

  const load = useCallback(async () => {
    setQueue(await getWithdrawalQueue());
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!queue) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-96" />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="برداشت‌ها"
        description="صف بررسی برداشت‌ها. روی هر ردیف بزنید تا بررسی کنید."
      />

      <DataTable
        columns={columns}
        data={queue}
        emptyMessage="صف برداشت خالی است."
        onRowClick={setSelected}
      />

      <Card className="mt-4 border-sky-500/30 bg-sky-500/5">
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">
          پنل کلید خزانه را ندارد؛ تأیید فقط یک ردیف برای امضاکننده‌ی جدا می‌سازد. مبلغ ۲۵ و بیشتر تأیید دو مدیر مالی متفاوت می‌خواهد.
        </CardContent>
      </Card>

      <ReviewDialog item={selected} onClose={() => setSelected(null)} onChanged={load} />
    </div>
  );
}

export default function WithdrawalsPage() {
  return (
    <PermissionGate permission="withdrawals.view">
      <Withdrawals />
    </PermissionGate>
  );
}
