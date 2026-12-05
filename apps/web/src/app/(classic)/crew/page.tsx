"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calculator, Eye, Fish, Minus, Plus, Shield, Smile, Truck, Users, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { ApiError, assignCrew, dismissCrew, getHideout, hireCrew } from "@/lib/api";
import type { CrewJob, Hideout } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { goodMeta } from "@/components/game/goods";
import { digitsOnly, districtName, jobName, num } from "@/lib/fa";

const jobs: { key: CrewJob; label: string; hint: string; icon: typeof Fish }[] = [
  { key: "fishers", label: jobName.fishers, hint: "هر کدوم ساعتی ۳ ماهی میارن", icon: Fish },
  { key: "runners", label: jobName.runners, hint: "هر کدوم ساعتی ۲ تا جنس محله درمیارن", icon: Truck },
  { key: "accountants", label: jobName.accountants, hint: "هر کدوم ساعتی ۱ فوت‌وفن درمیارن", icon: Calculator },
  { key: "muscle", label: jobName.muscle, hint: "دستبرد می‌زنن و از مخفیگاه دفاع می‌کنن", icon: Shield },
  { key: "lookouts", label: jobName.lookouts, hint: "از رقیب‌ها خبر میارن و جاسوس‌هاشون رو می‌گیرن", icon: Eye },
];

export default function CrewPage() {
  const router = useRouter();
  const [hideout, setHideout] = React.useState<Hideout | null>(null);
  const [draft, setDraft] = React.useState<Record<CrewJob, number> | null>(null);
  const [hire, setHire] = React.useState("5");
  const [error, setError] = React.useState<ApiError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);

  const apply = React.useCallback((h: Hideout) => {
    setHideout(h);
    setDraft({ ...h.crew.jobs });
  }, []);

  const refetch = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      apply(await getHideout());
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    } finally {
      setLoading(false);
    }
  }, [router, apply]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => refetch());
    return () => cancelAnimationFrame(frame);
  }, [refetch]);

  async function run(action: () => Promise<Hideout>, success: string) {
    setBusy(true);
    try {
      apply(await action());
      toast.success(success);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "یه مشکلی پیش اومد. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  if (loading && !hideout) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={6} />
      </main>
    );
  }

  if (error || !hideout || !draft) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error?.message} onRetry={refetch} />
      </main>
    );
  }

  const crew = hideout.crew;
  const assigned = Object.values(draft).reduce((a, b) => a + b, 0);
  const idle = crew.total - assigned;
  const changed = jobs.some((j) => draft[j.key] !== crew.jobs[j.key]);
  const hireN = Math.max(0, Math.floor(Number(hire) || 0));
  const room = crew.cap - crew.total;
  const fish = hideout.goods.find((g) => g.key === "fish")?.amount ?? 0;
  const racket = goodMeta[hideout.district.racket];

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">نیروها</h1>
          <p className="text-xs text-text-muted">
            {hideout.name} • {districtName(hideout.district.name)}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/hideout">
            <Warehouse /> مخفیگاه
          </Link>
        </Button>
      </header>

      <Card className="flex flex-col gap-3 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated">
            <Users className="size-5 text-ice" strokeWidth={1.5} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-display text-lg font-semibold tabular-nums">
              {num(crew.total)} از {num(crew.cap)} پنگوئن
            </p>
            <p className="text-xs text-text-muted">{num(crew.idle)} تا بیکارن • ساختمان اصلی بزرگ‌تر بشه، جای بیشتری داری</p>
          </div>
        </div>
        <Progress value={crew.cap > 0 ? (crew.total / crew.cap) * 100 : 0} />
        <div className="flex items-center gap-2 text-xs">
          <Smile className="size-4 text-text-muted" />
          <span className="tabular-nums">روحیه {num(crew.morale)}٪</span>
          <span className="text-text-muted">
            • کافه مخفی، ساختمان اصلی و ساخت‌وساز محله روحیه رو می‌برن بالا؛ شلوغی میارتش پایین
          </span>
        </div>
      </Card>

      <section aria-label="استخدام" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">استخدام</span>
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <Input
              inputMode="numeric"
              min={1}
              max={Math.max(1, room)}
              value={hire}
              onChange={(e) => setHire(digitsOnly(e.target.value))}
              aria-label="چند تا پنگوئن"
            />
            <Button
              disabled={busy || hireN < 1 || hireN > room || hireN * crew.hireFish > fish}
              onClick={() => run(() => hireCrew(hireN), `${num(hireN)} تا پنگوئن اومدن سر کار`)}
            >
              <Plus /> استخدام کن
            </Button>
          </div>
          <p className="text-xs text-text-muted tabular-nums">
            هر کدوم {num(crew.hireFish)} ماهی • {num(hireN)} تا می‌شه {num(hireN * crew.hireFish)} ماهی • جا برای {num(Math.max(0, room))} تای دیگه داری
          </p>
          {crew.idle > 0 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => run(() => dismissCrew(crew.idle), "بیکارها رفتن خونه‌شون")}
            >
              {num(crew.idle)} تا بیکار رو بفرست خونه
            </Button>
          )}
        </Card>
      </section>

      <section aria-label="کارها" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">
          کارها • {num(idle)} تا بیکار
        </span>
        {jobs.map((j) => {
          const Icon = j.icon;
          const n = draft[j.key];
          return (
            <Card key={j.key} className="flex items-center gap-3 p-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-border bg-surface-elevated text-text-muted">
                <Icon className="size-4" strokeWidth={1.5} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-semibold tracking-tight">{j.label}</p>
                <p className="truncate text-[11px] text-text-muted">
                  {j.key === "runners" ? `هر کدوم ساعتی ۲ تا ${racket.label} درمیارن` : j.hint}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`${j.label} کمتر`}
                disabled={busy || n <= 0}
                onClick={() => setDraft({ ...draft, [j.key]: n - 1 })}
              >
                <Minus />
              </Button>
              <span className="w-8 text-center font-display text-sm tabular-nums">{num(n)}</span>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`${j.label} بیشتر`}
                disabled={busy || idle <= 0}
                onClick={() => setDraft({ ...draft, [j.key]: n + 1 })}
              >
                <Plus />
              </Button>
            </Card>
          );
        })}
        <div className="flex items-center justify-between gap-3">
          {changed ? <Badge variant="ice">هنوز ذخیره نشده</Badge> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={!changed || busy} onClick={() => setDraft({ ...crew.jobs })}>
              برگرد
            </Button>
            <Button size="sm" disabled={!changed || busy || idle < 0} onClick={() => run(() => assignCrew(draft), "کارها ذخیره شد")}>
              ذخیره کن
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}
