"use client";

import { useState } from "react";
import { toast } from "sonner";
import { sanctionPlayer, type SanctionKind } from "@/lib/game-api";
import { useSession } from "@/lib/session";
import { ReasonDialog } from "@/components/reason-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const DURATIONS: { hours: number; label: string }[] = [
  { hours: 1, label: "۱ ساعت" },
  { hours: 6, label: "۶ ساعت" },
  { hours: 24, label: "۱ روز" },
  { hours: 72, label: "۳ روز" },
  { hours: 168, label: "۱ هفته" },
  { hours: 720, label: "۱ ماه" },
  { hours: 0, label: "همیشگی" },
];

/**
 * Ban or mute a player. The kinds and lengths on offer follow the admin's
 * permissions: sanctions.mute alone allows mutes up to a week.
 */
export function SanctionDialog({
  userId,
  username,
  trigger,
  defaultKind = "MUTE",
  onDone,
}: {
  userId: string;
  username: string;
  trigger: React.ReactNode;
  defaultKind?: SanctionKind;
  onDone?: () => void;
}) {
  const { can } = useSession();
  const canBan = can("sanctions.ban");
  const [kind, setKind] = useState<SanctionKind>(canBan ? defaultKind : "MUTE");
  const [hours, setHours] = useState(24);
  const [note, setNote] = useState("");
  const allowed = DURATIONS.filter((d) => canBan || (d.hours > 0 && d.hours <= 168));
  const length = DURATIONS.find((d) => d.hours === hours)?.label ?? "";

  const consequence =
    kind === "BAN"
      ? `${username} ${hours ? `تا ${length} دیگر` : "برای همیشه"} نمی‌تواند وارد بازی شود، از همه‌ی دستگاه‌ها بیرون می‌افتد و در مبارزه‌ی شب هم نیست. مخفیگاه، ماهی و سکه‌هایش سر جایش می‌ماند.`
      : `${username} ${hours ? `تا ${length} دیگر` : "برای همیشه"} نمی‌تواند پیام خصوصی، چت محله یا چت باند بفرستد. بقیه‌ی بازی برایش عادی است و یک خبر می‌گیرد که ساکت شده.`;

  return (
    <ReasonDialog
      trigger={trigger}
      title={`تنبیه ${username}`}
      description="نوع و مدت را انتخاب کنید. هر وقت خواستید از صفحه‌ی «بن و سکوت» برش می‌دارید."
      consequence={consequence}
      confirmLabel={kind === "BAN" ? "بن کن" : "ساکتش کن"}
      destructive={kind === "BAN"}
      onConfirm={async (p) => {
        await sanctionPlayer(userId, kind, hours, note.trim(), p);
        toast.success(kind === "BAN" ? `${username} بن شد` : `${username} ساکت شد`);
        onDone?.();
      }}
    >
      <div className="space-y-1">
        <Label>نوع</Label>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setKind("MUTE")}
            className={`flex-1 rounded-md border p-2 text-sm ${kind === "MUTE" ? "border-amber-400 bg-amber-500/10" : ""}`}
          >
            سکوت <div className="text-[11px] text-muted-foreground">فقط پیام نفرستد</div>
          </button>
          <button
            type="button"
            disabled={!canBan}
            onClick={() => setKind("BAN")}
            className={`flex-1 rounded-md border p-2 text-sm disabled:opacity-40 ${kind === "BAN" ? "border-red-400 bg-red-500/10" : ""}`}
            title={canBan ? undefined : "نقش شما اجازه‌ی بن ندارد"}
          >
            بن <div className="text-[11px] text-muted-foreground">کلاً وارد بازی نشود</div>
          </button>
        </div>
      </div>
      <div className="space-y-1">
        <Label>مدت</Label>
        <div className="flex flex-wrap gap-1.5">
          {allowed.map((d) => (
            <button
              key={d.hours}
              type="button"
              onClick={() => setHours(d.hours)}
              className={`rounded-md border px-2.5 py-1 text-xs ${hours === d.hours ? "border-sky-400 bg-sky-500/10" : ""}`}
            >
              {d.label}
            </button>
          ))}
        </div>
        {!canBan ? <p className="text-[11px] text-muted-foreground">سکوت بیشتر از یک هفته و بن، کار گیم‌مستر یا مدیر امنیت است.</p> : null}
      </div>
      <div className="space-y-1">
        <Label>پیامی که بازیکن می‌بیند (اختیاری)</Label>
        <Input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: لطفاً در چت محترمانه حرف بزن." />
      </div>
    </ReasonDialog>
  );
}
