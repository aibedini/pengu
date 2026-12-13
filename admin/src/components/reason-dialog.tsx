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
import { errorText } from "@/lib/fa";

const schema = z.object({
  reason: z.string().trim().min(10, "دلیل را بنویسید (دست‌کم ۱۰ حرف). این دلیل برای همیشه در کارنامه‌ی مدیرها می‌ماند."),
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
  confirmLabel = "انجام بده",
  destructive = false,
  consequence,
  children,
  onConfirm,
}: {
  trigger: React.ReactNode;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  /** «چه می‌شود؟» — one or two plain lines on what happens after confirming. */
  consequence?: string;
  /** Extra fields shown above the reason (amounts, names, durations). */
  children?: React.ReactNode;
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
      setServerError(errorText(err));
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
        {consequence ? (
          <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-sm leading-7">
            <span className="font-medium text-amber-300">چه می‌شود؟ </span>
            {consequence}
          </div>
        ) : null}
        <form onSubmit={submit} className="space-y-4">
          {children}
          <div className="space-y-2">
            <Label htmlFor="reason">
              دلیل <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="reason"
              placeholder="چرا این کار لازم است؟ مثلاً: «طبق تیکت ۴۴۱، باگ ساخت جبران شد». این متن پاک نمی‌شود."
              {...register("reason")}
            />
            {errors.reason ? <p className="text-xs text-red-400">{errors.reason.message}</p> : null}
          </div>
          <div className="space-y-2">
            <Label htmlFor="reference">شماره‌ی تیکت یا پرونده (اختیاری)</Label>
            <Input id="reference" placeholder="مثلاً TICKET-441" {...register("reference")} />
          </div>
          {serverError ? <p className="text-xs text-red-400">{serverError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              بی‌خیال
            </Button>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={isSubmitting}>
              {isSubmitting ? "یک لحظه…" : confirmLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
