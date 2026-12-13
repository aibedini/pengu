"use client";

import { useState } from "react";
import { toast } from "sonner";
import { issueGrant } from "@/lib/mock/api-ext";
import type { GrantType } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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

const GRANT_TYPES: { value: GrantType; label: string }[] = [
  { value: "VOUCHER_COINS", label: "سکه‌ی هدیه" },
  { value: "COSMETIC", label: "آیتم ظاهری" },
  { value: "NON_CASH_ITEM", label: "آیتم غیرنقدی" },
];

/**
 * A3 grants: the only sanctioned way to credit a player. Paid equipment is
 * never added directly — everything goes through an audited grant.
 * Same sensitive-action pattern as ReasonDialog (reason min 10 chars).
 */
export function GrantDialog({ userId, username }: { userId: string; username: string }) {
  const { session, can } = useSession();
  const [open, setOpen] = useState(false);
  const [grantType, setGrantType] = useState<GrantType>("VOUCHER_COINS");
  const [amount, setAmount] = useState("");
  const [itemCode, setItemCode] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!session || !can("grants.issue")) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };
  const isVoucher = grantType === "VOUCHER_COINS";

  const reset = () => {
    setGrantType("VOUCHER_COINS");
    setAmount("");
    setItemCode("");
    setReason("");
    setReference("");
    setError(null);
  };

  const submit = async () => {
    const trimmedReason = reason.trim();
    if (trimmedReason.length < 10) {
      setError("Reason is required (min 10 characters) — it is written to the immutable audit log.");
      return;
    }
    const parsedAmount = Number(amount);
    if (isVoucher && (!Number.isFinite(parsedAmount) || parsedAmount <= 0)) {
      setError("مقدار هدیه باید بیشتر از صفر باشد.");
      return;
    }
    if (!isVoucher && !itemCode.trim()) {
      setError("برای هدیه‌ی کالا کد کالا لازم است.");
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await issueGrant(userId, admin, {
        grantType,
        amount: isVoucher ? parsedAmount : undefined,
        itemCode: isVoucher ? undefined : itemCode.trim(),
        reason: trimmedReason,
        reference: reference.trim() || undefined,
      });
      toast.success(
        isVoucher
          ? `${parsedAmount.toLocaleString("fa-IR")} سکه‌ی هدیه برای ${username} ثبت شد`
          : `Granted ${itemCode.trim()} to ${username}`,
      );
      reset();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "هدیه ثبت نشد");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline">دادن آیتم</Button>} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Grant to {username}</DialogTitle>
          <DialogDescription>
            یک هدیه‌ی ثبت‌شده می‌دهد. تجهیزات پولی هیچ‌وقت مستقیم داده نمی‌شود.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>نوع هدیه</Label>
            <Select value={grantType} onValueChange={(v) => setGrantType(v as GrantType)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {GRANT_TYPES.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {isVoucher ? (
            <div className="space-y-2">
              <Label htmlFor="grant-amount">
                تعداد (سکه‌ی هدیه) <span className="text-red-400">*</span>
              </Label>
              <Input
                id="grant-amount"
                type="number"
                min={1}
                placeholder="مثلاً ۵۰۰"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="grant-item-code">
                کد آیتم <span className="text-red-400">*</span>
              </Label>
              <Input
                id="grant-item-code"
                placeholder="مثلاً IRON_VEST_V1"
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                className="font-mono"
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="grant-reason">
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="grant-reason"
              placeholder="چرا این هدیه لازم است؟ این متن پاک نمی‌شود."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="grant-reference">
              پرونده <span className="text-red-400">*</span>
            </Label>
            <Input
              id="grant-reference"
              placeholder="مثلاً TICKET-441"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              بی‌خیال
            </Button>
            <Button type="button" onClick={() => void submit()} disabled={submitting}>
              {submitting ? "Working…" : "ثبت هدیه"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
