"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { createLedgerAdjustment, searchLedger } from "@/lib/mock/api-ext";
import type { LedgerEntry } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { DataTable } from "@/components/data-table";
import { StatusBadge } from "@/components/status-badge";
import { PermissionGate } from "@/components/permission-gate";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const columns: ColumnDef<LedgerEntry, unknown>[] = [
  {
    accessorKey: "createdAt",
    header: "زمان",
    cell: ({ getValue }) => (
      <span className="text-xs text-muted-foreground">{new Date(String(getValue())).toLocaleString("fa-IR")}</span>
    ),
  },
  {
    id: "flow",
    header: "بدهکار ← بستانکار",
    cell: ({ row }) => (
      <span className="font-mono text-xs">
        {row.original.debitAccount} <span className="text-muted-foreground">→</span> {row.original.creditAccount}
      </span>
    ),
  },
  {
    id: "amount",
    header: "مبلغ",
    cell: ({ row }) => (
      <span className="font-mono tabular-nums">
        {row.original.amount.toLocaleString("fa-IR")} {row.original.currency}
      </span>
    ),
  },
  { accessorKey: "reason", header: "دلیل", cell: ({ getValue }) => <StatusBadge value={String(getValue())} /> },
  {
    id: "reference",
    header: "پرونده",
    cell: ({ row }) =>
      row.original.referenceType ? (
        <span className="font-mono text-xs text-muted-foreground">
          {row.original.referenceType}:{row.original.referenceId}
        </span>
      ) : (
        <span className="text-xs text-muted-foreground">—</span>
      ),
  },
  {
    accessorKey: "idempotencyKey",
    header: "کلید یکتا",
    cell: ({ getValue }) => (
      <span className="font-mono text-xs text-muted-foreground">{String(getValue()).slice(0, 12)}…</span>
    ),
  },
];

const adjustmentSchema = z.object({
  debitAccount: z.string().trim().min(1, "حساب بدهکار لازم است."),
  creditAccount: z.string().trim().min(1, "حساب بستانکار لازم است."),
  amount: z.number().positive("مبلغ باید بیشتر از صفر باشد."),
  reason: z.string().trim().min(10, "Reason is required (min 10 characters) — it is written to the immutable audit log."),
  reference: z.string().trim().optional(),
});

type AdjustmentValues = z.infer<typeof adjustmentSchema>;

function AdjustmentDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: () => void;
}) {
  const { session } = useSession();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AdjustmentValues>({ resolver: zodResolver(adjustmentSchema) });

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const entry = await createLedgerAdjustment(
        {
          debitAccount: values.debitAccount,
          creditAccount: values.creditAccount,
          amount: values.amount,
          reason: values.reason,
        },
        admin,
        { reason: values.reason, reference: values.reference || undefined },
      );
      toast.success(`Adjustment ${entry.id} posted`);
      reset();
      onOpenChange(false);
      onCreated();
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "اصلاحیه ثبت نشد");
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>اصلاح تازه در دفتر حساب</DialogTitle>
          <DialogDescription>
            یک ردیف دوطرفه‌ی جبرانی ثبت می‌شود. اصلاح ۱۰۰ سکه و بیشتر شماره‌ی پرونده و تأیید نفر دوم می‌خواهد.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="debitAccount">
                حساب بدهکار <span className="text-red-400">*</span>
              </Label>
              <Input id="debitAccount" placeholder="user:u_123:cash" className="font-mono text-xs" {...register("debitAccount")} />
              {errors.debitAccount ? <p className="text-xs text-red-400">{errors.debitAccount.message}</p> : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="creditAccount">
                حساب بستانکار <span className="text-red-400">*</span>
              </Label>
              <Input id="creditAccount" placeholder="system:operations" className="font-mono text-xs" {...register("creditAccount")} />
              {errors.creditAccount ? <p className="text-xs text-red-400">{errors.creditAccount.message}</p> : null}
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="amount">
              مبلغ (سکه) <span className="text-red-400">*</span>
            </Label>
            <Input id="amount" type="number" min={1} step={1} {...register("amount", { valueAsNumber: true })} />
            {errors.amount ? <p className="text-xs text-red-400">{errors.amount.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="adjust-reason">
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="adjust-reason"
              placeholder="چرا این اصلاح لازم است؟ این متن پاک نمی‌شود."
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-400">{errors.reason.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="adjust-reference">شماره‌ی پرونده (برای ۱۰۰ و بیشتر لازم است)</Label>
            <Input id="adjust-reference" placeholder="مثلاً TICKET-441" {...register("reference")} />
          </div>
          {serverError ? <p className="text-xs text-red-400">{serverError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              بی‌خیال
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Posting…" : "ثبت اصلاحیه"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Ledger() {
  const { can } = useSession();
  const [q, setQ] = useState("");
  const [entries, setEntries] = useState<LedgerEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [adjustOpen, setAdjustOpen] = useState(false);

  const run = useCallback(async () => {
    setLoading(true);
    setEntries(await searchLedger({ q }));
    setLoading(false);
  }, [q]);

  useEffect(() => {
    const t = setTimeout(run, 200); // debounce
    return () => clearTimeout(t);
  }, [run]);

  return (
    <div>
      <PageHeader
        title="دفتر حساب"
        description="دفتر حساب دوطرفه. هر موجودی از جمع همین ردیف‌ها درمی‌آید."
      >
        {can("ledger.adjust") && (
          <Button size="sm" onClick={() => setAdjustOpen(true)}>
            اصلاح تازه
          </Button>
        )}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="شناسه، حساب، دلیل یا پرونده…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        {entries ? (
          <span className="text-sm text-muted-foreground">{entries.length} entr{entries.length === 1 ? "y" : "ies"}</span>
        ) : null}
      </div>

      <DataTable
        columns={columns}
        data={entries ?? []}
        emptyMessage={loading ? "Searching…" : "ردیفی در دفتر پیدا نشد."}
      />

      <Card className="mt-4 border-sky-500/30 bg-sky-500/5">
        <CardContent className="px-4 py-3 text-sm text-muted-foreground">
          دکمه‌ی «عوض کردن موجودی» نداریم. هر اصلاح یک ردیف جبرانی در دفتر حساب است، با دلیل، و بالای سقف با تأیید دو نفر.
        </CardContent>
      </Card>

      <AdjustmentDialog open={adjustOpen} onOpenChange={setAdjustOpen} onCreated={run} />
    </div>
  );
}

export default function LedgerPage() {
  return (
    <PermissionGate permission="ledger.view">
      <Ledger />
    </PermissionGate>
  );
}
