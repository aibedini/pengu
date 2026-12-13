"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { addSupportNote, getSupportNotes } from "@/lib/mock/api-ext";
import type { SupportNote } from "@/lib/types-ext";
import { useSession } from "@/lib/session";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type Escalation = "NONE" | "FINANCE" | "RISK";

export function SupportTab({ userId }: { userId: string }) {
  const { session } = useSession();
  const [notes, setNotes] = useState<SupportNote[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [escalateTo, setEscalateTo] = useState<Escalation>("NONE");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setNotes(await getSupportNotes(userId));
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!session) return null;
  const admin = { adminId: session.adminId, displayName: session.displayName };

  const submit = async () => {
    if (!note.trim()) {
      setFormError("متن یادداشت لازم است.");
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      await addSupportNote(userId, note.trim(), escalateTo === "NONE" ? null : escalateTo, admin);
      toast.success(escalateTo === "NONE" ? "یادداشت ثبت شد" : `یادداشت ثبت شد و به ${escalateTo} ارجاع شد`);
      setNote("");
      setEscalateTo("NONE");
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "یادداشت ثبت نشد");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm">افزودن یادداشت</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
            پشتیبانی به موجودی و تنظیمات دست نمی‌زند؛ اگر لازم است به مالی یا امنیت بسپارید.
          </p>
          <div className="space-y-2">
            <Label htmlFor="support-note">
              یادداشت <span className="text-red-400">*</span>
            </Label>
            <Textarea
              id="support-note"
              placeholder="بازیکن چه گفت؟ چه چیزی را بررسی کردید؟"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>سپردن به</Label>
            <Select value={escalateTo} onValueChange={(v) => setEscalateTo(v as Escalation)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="NONE">به کسی نسپار</SelectItem>
                <SelectItem value="FINANCE">مالی</SelectItem>
                <SelectItem value="RISK">ریسک</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {formError ? <p className="text-xs text-red-400">{formError}</p> : null}
          <Button type="button" size="sm" onClick={() => void submit()} disabled={submitting}>
            {submitting ? "Working…" : "ثبت یادداشت"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Notes ({notes?.length ?? 0})</CardTitle>
        </CardHeader>
        <CardContent>
          {error ? (
            <p className="text-sm text-red-400">{error}</p>
          ) : !notes ? (
            <div className="space-y-2">
              <Skeleton className="h-16" />
              <Skeleton className="h-16" />
            </div>
          ) : notes.length ? (
            <div className="space-y-3">
              {notes.map((n) => (
                <div key={n.id} className="rounded-md border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-medium">{n.adminName}</span>
                    <span className="text-xs text-muted-foreground">
                      {new Date(n.createdAt).toLocaleString("fa-IR")}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm">{n.note}</p>
                  {n.escalatedTo && (
                    <div className="mt-2">
                      <StatusBadge value={`ESCALATED_${n.escalatedTo}`} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="py-6 text-center text-sm text-muted-foreground">هنوز یادداشتی نیست.</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
