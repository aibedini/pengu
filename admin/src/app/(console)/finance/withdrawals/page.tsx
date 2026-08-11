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
  { accessorKey: "username", header: "Username", cell: ({ getValue }) => <span className="font-medium">{String(getValue())}</span> },
  {
    accessorKey: "amount",
    header: "Amount",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  { accessorKey: "fee", header: "Fee", cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue())}</span> },
  {
    accessorKey: "netAmount",
    header: "Net",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  {
    accessorKey: "walletAddress",
    header: "Wallet",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs text-muted-foreground">{String(getValue()).slice(0, 10)}…</span>
    ),
  },
  {
    accessorKey: "accountAgeDays",
    header: "Age (d)",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue())}</span>,
  },
  {
    accessorKey: "depositTotal",
    header: "Deposits",
    cell: ({ getValue }) => <span className="font-mono tabular-nums">{Number(getValue()).toLocaleString()}</span>,
  },
  {
    accessorKey: "winLossNet",
    header: "Win/Loss",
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
    header: "Risk",
    cell: ({ getValue }) => {
      const score = Number(getValue());
      return <span className={`font-mono tabular-nums ${riskClass(score)}`}>{score}</span>;
    },
  },
  { accessorKey: "status", header: "Status", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    id: "approvals",
    header: "Approvals",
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
      toast.success(`Withdrawal ${item.id} rejected — reserved coins released`);
      reset();
      onOpenChange(false);
      onDone();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Rejection failed");
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reject withdrawal {item.id}</DialogTitle>
          <DialogDescription>
            Rejection releases the reserved coins back to the player balance. The reason code and free-text
            reason are written to the immutable audit log.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label>
              Reason code <span className="text-red-400">*</span>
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
              Reason <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="reject-reason"
              placeholder="Why is this withdrawal rejected? Shown to Finance/Risk reviewers, recorded in the audit log."
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-400">{errors.reason.message}</p> : null}
          </div>
          {serverError ? <p className="text-xs text-red-400">{serverError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={isSubmitting}>
              {isSubmitting ? "Rejecting…" : "Reject withdrawal"}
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
                Requested by {item.username} · {new Date(item.requestedAt).toLocaleString()}
              </DialogDescription>
            </DialogHeader>

            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              <Field label="Amount">{item.amount.toLocaleString()} CASH</Field>
              <Field label="Fee">{item.fee}</Field>
              <Field label="Net payout">{item.netAmount.toLocaleString()}</Field>
              <Field label="User ID">{item.userId}</Field>
              <Field label="Approvals">
                {item.approvals.length}/{item.requiredApprovals}
              </Field>
              <Field label="Wallet">
                <span className="break-all text-xs">{item.walletAddress}</span>
              </Field>
            </div>

            <div>
              <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Recent context
              </div>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Field label="Account age">{item.accountAgeDays} days</Field>
                <Field label="Deposit total">{item.depositTotal.toLocaleString()}</Field>
                <Field label="Win/Loss net">
                  <span className={item.winLossNet > 0 ? "text-emerald-400" : item.winLossNet < 0 ? "text-red-400" : ""}>
                    {item.winLossNet > 0 ? `+${item.winLossNet}` : item.winLossNet}
                  </span>
                </Field>
                <Field label="Risk score">
                  <span className={riskClass(item.riskScore)}>{item.riskScore}/100</span>
                </Field>
              </div>
            </div>

            {item.approvals.length > 0 && (
              <div>
                <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Approvals recorded
                </div>
                <div className="space-y-1">
                  {item.approvals.map((a) => (
                    <div key={`${a.adminName}-${a.at}`} className="font-mono text-xs text-muted-foreground">
                      {a.adminName} · {new Date(a.at).toLocaleString()}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
              {actionable && can("withdrawals.approve") && (
                <>
                  <Button variant="destructive" onClick={() => setRejectOpen(true)}>
                    Reject
                  </Button>
                  <ReasonDialog
                    trigger={<Button>Approve</Button>}
                    title={`Approve withdrawal ${item.id}`}
                    description={`Records your approval for ${item.username}'s payout of ${item.netAmount} CASH. The two-man rule applies: duplicate approvals by the same admin are rejected by the backend.`}
                    confirmLabel="Record approval"
                    onConfirm={async (payload) => {
                      await approveWithdrawal(item.id, admin, payload);
                      toast.success(`Approval recorded for ${item.id}`);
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
        title="Withdrawals"
        description="Review queue: REQUESTED → PENDING_REVIEW → APPROVED → BROADCAST → CONFIRMED / REJECTED / CANCELLED. Click a row to review."
      />

      <DataTable
        columns={columns}
        data={queue}
        emptyMessage="Withdrawal queue is empty."
        onRowClick={setSelected}
      />

      <Card className="mt-4 border-sky-500/30 bg-sky-500/5">
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">
          Admin panel never holds treasury keys — approval only creates a record for the separate signer.
          Amounts ≥ 25 require two distinct Finance approvers.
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
