"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Shield, ShieldCheck, Swords, Users } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getRaidBoard, raidHideout, scoutHideout } from "@/lib/api";
import type { RaidBoard, RaidTarget, ScoutResult } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/game/empty-state";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { compact } from "@/components/game/goods";
import { cn } from "@/lib/utils";
import { ago, districtName, goodsList, num, timeLeft } from "@/lib/fa";

const lootText = goodsList;

export default function RaidsPage() {
  const router = useRouter();
  const [board, setBoard] = React.useState<RaidBoard | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState<string | null>(null);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setBoard(await getRaidBoard());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    } finally {
      setLoading(false);
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  async function scout(t: RaidTarget) {
    setBusy(t.hideoutId);
    try {
      const r = await scoutHideout(t.hideoutId);
      if (r.success) toast.success(`دیده‌بانت از ${t.name} برگشت`, { description: "خبرهاش رو پایین ببین." });
      else toast.error(`دیده‌بانت تو ${t.name} گیر افتاد`, { description: "صاحبش هم فهمید کی فرستادش." });
      setBoard(await getRaidBoard());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "جاسوسی نشد. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  async function raid(t: RaidTarget) {
    setBusy(t.hideoutId);
    try {
      const r = await raidHideout(t.hideoutId);
      if (r.won) toast.success(`دستبرد به ${t.name} جواب داد!`, { description: `${lootText(r.loot)} آوردی. ${num(r.muscleLost)} تا قلدر از دست دادی.` });
      else toast.error(`دستبرد به ${t.name} نگرفت`, { description: `${num(r.muscleLost)} تا قلدر از دست دادی.` });
      setBoard(await getRaidBoard());
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "دستبرد نشد. دوباره امتحان کن.");
    } finally {
      setBusy(null);
    }
  }

  if (loading && !board) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  if (error || !board) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const reportFor = (id: string): ScoutResult | undefined =>
    board.scoutReports.find((s) => s.hideoutId === id && s.success);
  const cooldown = timeLeft(board.nextRaidAt);
  const shield = timeLeft(board.shieldUntil);
  const tooSmall = board.headquarters < board.minHeadquarters;

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">دستبرد</h1>
          <p className="text-xs text-text-muted">از مخفیگاه رقیب‌ها جنس بدزد. سکه هیچ‌وقت دزدیده نمی‌شه.</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/crew">
            <Users /> نیروها
          </Link>
        </Button>
      </header>

      <Card className="grid grid-cols-2 gap-3 p-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.16em] text-text-muted">زور حمله</p>
          <p className="font-display text-lg font-semibold tabular-nums">{num(board.attackPower)}</p>
          <p className="text-xs text-text-muted tabular-nums">{num(board.muscle)} تا قلدر</p>
        </div>
        <div>
          <p className="text-[11px] font-medium tracking-[0.16em] text-text-muted">زور دفاع</p>
          <p className="font-display text-lg font-semibold tabular-nums">{num(board.defensePower)}</p>
          <p className="text-xs text-text-muted tabular-nums">از هر جنس {compact(board.protected)} تا قایمه و دزدیده نمی‌شه</p>
        </div>
        <div className="col-span-2 flex flex-wrap gap-2">
          <Badge variant="default">{num(board.lookouts)} دیده‌بان</Badge>
          {cooldown && <Badge variant="combat">دستبرد بعدی: {cooldown} دیگه</Badge>}
          {shield && (
            <Badge variant="success">
              <ShieldCheck className="size-3" /> تا {shield} دیگه در امانی
            </Badge>
          )}
        </div>
      </Card>

      <section aria-label="هدف‌ها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">مخفیگاه رقیب‌ها</span>
        {tooSmall ? (
          <EmptyState
            icon={Shield}
            title={`اول ساختمان اصلی رو برسون به سطح ${num(board.minHeadquarters)}`}
            description="خانواده‌های تازه‌کار نه دستبرد می‌زنن، نه کسی بهشون دستبرد می‌زنه. ساختمان اصلی رو بزرگ کن تا وارد بازی بشی."
          />
        ) : board.targets.length === 0 ? (
          <EmptyState icon={Swords} title="فعلاً هدفی نیست" description="رقیب‌هایی که هم‌اندازه‌ی تو هستن اینجا پیدا می‌شن." />
        ) : (
          board.targets.map((t) => {
            const rep = reportFor(t.hideoutId)?.report;
            return (
              <Card key={t.hideoutId} className="flex flex-col gap-2 p-4">
                <div className="flex items-center gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
                    <Swords className="size-4" strokeWidth={1.5} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display text-sm font-semibold tracking-tight">{t.name}</p>
                    <p className="truncate text-[11px] text-text-muted">
                      {t.owner} • {districtName(t.districtName)} • ساختمان اصلی سطح {num(t.headquarters)}
                    </p>
                  </div>
                </div>
                {rep && (
                  <p className="text-xs text-text-muted">
                    آخرین خبر: {num(rep.muscle)} قلدر، زور دفاع {num(rep.defensePower)}، از هر جنس {compact(rep.protected)} قایمه. تو انبارش:{" "}
                    {lootText(rep.goods)}
                  </p>
                )}
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy !== null || board.lookouts < 1}
                    onClick={() => scout(t)}
                  >
                    <Eye /> جاسوسی • {num(board.scoutFish)} ماهی
                  </Button>
                  <Button size="sm" variant="combat" disabled={busy !== null || !board.canRaid} onClick={() => raid(t)}>
                    <Swords /> دستبرد بزن
                  </Button>
                </div>
              </Card>
            );
          })
        )}
      </section>

      <section aria-label="دستبردهای قبلی" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">دستبردهای قبلی</span>
        {board.raids.length === 0 ? (
          <EmptyState icon={Shield} title="هنوز دستبردی نبوده" />
        ) : (
          board.raids.map((r) => (
            <Card key={r.id} className="flex items-center gap-3 p-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm">
                  {r.role === "attacker" ? `به ${r.opponent} دستبرد زدی` : `${r.opponent} به ${r.hideoutName} دستبرد زد`}
                </p>
                <p className="text-[11px] text-text-muted">
                  حمله {num(r.attackPower)} در برابر دفاع {num(r.defensePower)} • {num(r.muscleLost)} قلدر از دست رفت •{" "}
                  {ago(r.createdAt)}
                </p>
                {Object.keys(r.loot).length > 0 && (
                  <p className="text-[11px] text-text-muted">جنس: {lootText(r.loot)}</p>
                )}
              </div>
              <Badge variant={r.won ? "success" : "danger"} className={cn("shrink-0")}>
                {r.won ? "بردی" : "باختی"}
              </Badge>
            </Card>
          ))
        )}
      </section>
    </main>
  );
}
