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
  { value: "VOUCHER_COINS", label: "Voucher coins" },
  { value: "COSMETIC", label: "Cosmetic item" },
  { value: "NON_CASH_ITEM", label: "Non-cash item" },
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
      setError("Voucher grant requires a positive amount.");
      return;
    }
    if (!isVoucher && !itemCode.trim()) {
      setError("Item grant requires an item code.");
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
          ? `Granted ${parsedAmount.toLocaleString()} voucher coins to ${username}`
          : `Granted ${itemCode.trim()} to ${username}`,
      );
      reset();
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Grant failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button size="sm" variant="outline">Grant</Button>} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Grant to {username}</DialogTitle>
          <DialogDescription>
            Issues an audited grant. Paid equipment is never added directly — this is the only
            sanctioned path, and it is recorded in the audit log.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Grant type</Label>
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
                Amount (voucher coins) <span className="text-red-400">*</span>
              </Label>
              <Input
                id="grant-amount"
                type="number"
                min={1}
                placeholder="e.g. 500"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="grant-item-code">
                Item code <span className="text-red-400">*</span>
              </Label>
              <Input
                id="grant-item-code"
                placeholder="e.g. IRON_VEST_V1"
                value={itemCode}
                onChange={(e) => setItemCode(e.target.value)}
                className="font-mono"
              />
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="grant-reason">
              Reason <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="grant-reason"
              placeholder="Why is this grant necessary? Recorded in the immutable audit log."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="grant-reference">
              Reference <span className="text-red-400">*</span>
            </Label>
            <Input
              id="grant-reference"
              placeholder="e.g. CASE-1928, TICKET-441"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          {error ? <p className="text-xs text-red-400">{error}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void submit()} disabled={submitting}>
              {submitting ? "Working…" : "Issue grant"}
            </Button>
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
