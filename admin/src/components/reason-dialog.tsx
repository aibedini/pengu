"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SensitiveActionPayload } from "@/lib/types";

const schema = z.object({
  reason: z.string().trim().min(10, "Reason is required (min 10 characters) — it is written to the immutable audit log."),
  reference: z.string().trim().optional(),
});

type FormValues = z.infer<typeof schema>;

/**
 * Sensitive action pattern (A0): every mutating admin action must carry a
 * reason (and optionally a support ticket / case reference). This dialog is
 * the mandatory gateway — destructive buttons never call the API directly.
 */
export function ReasonDialog({
  trigger,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: (payload: SensitiveActionPayload) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  const submit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await onConfirm({ reason: values.reason, reference: values.reference || undefined });
      reset();
      setOpen(false);
    } catch (err) {
      setServerError(err instanceof Error ? err.message : "Action failed");
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={trigger as React.ReactElement} />
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reason">
              Reason <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="reason"
              placeholder="Why is this action necessary? Recorded in the immutable audit log."
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-400">{errors.reason.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reference">Reference (optional)</Label>
            <Input id="reference" placeholder="e.g. CASE-1928, TICKET-441" {...register("reference")} />
          </div>
          {serverError ? <p className="text-xs text-red-400">{serverError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={isSubmitting}>
              {isSubmitting ? "Working…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
