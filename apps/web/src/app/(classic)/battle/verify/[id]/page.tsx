"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleCheck, CircleX, Clock, ShieldCheck } from "lucide-react";

import { ApiError, getFight, getFightVerification } from "@/lib/api";
import type { FightDetail, FightVerification, LocalReplay } from "@/lib/types";
import { loadEngine, replayLocally, sameFight } from "@/lib/verify-engine";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { num } from "@/lib/fa";

type Check = { label: string; ok: boolean | null; note?: string };

function CheckRow({ c }: { c: Check }) {
  const Icon = c.ok === null ? Clock : c.ok ? CircleCheck : CircleX;
  const tone = c.ok === null ? "text-text-muted" : c.ok ? "text-ice" : "text-danger";
  return (
    <li className="flex items-start gap-3">
      <Icon className={`mt-0.5 size-4 shrink-0 ${tone}`} strokeWidth={1.75} />
      <div>
        <p className="text-sm">{c.label}</p>
        {c.note && <p className="text-xs text-text-muted">{c.note}</p>}
      </div>
    </li>
  );
}

export default function VerifyFightPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = React.use(params);
  const router = useRouter();
  const [data, setData] = React.useState<{ v: FightVerification; fight: FightDetail; local: LocalReplay } | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const [v, fight] = await Promise.all([getFightVerification(id), getFight(id), loadEngine()]);
      setData({ v, fight, local: replayLocally(v) });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err.message : "موتور بازی تو گوشیت باز نشد. اینترنتت رو چک کن و دوباره بزن.");
    }
  }, [id, router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  if (error) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error} onRetry={load} />
      </main>
    );
  }
  if (!data) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </main>
    );
  }

  const { v, fight, local } = data;
  const revealed = v.secret !== null;
  const same = !local.error && sameFight(local, fight, v.mySide);
  const checks: Check[] = [
    {
      label: "نسخه‌ی قوانین همونیه که دعوا باهاش انجام شده",
      ok: local.versionMatches,
      note: local.versionMatches ? undefined : `این دعوا با ${v.configVersion} انجام شده و موتور الان ${local.engineVersion}ه.`,
    },
    {
      label: "دعوا رو گوشی خودت از اول اجرا کرد و همون نتیجه دراومد",
      ok: same,
      note: `${num(local.exchanges)} دور، نتیجه از دید تو: ${
        { WIN: "برد", LOSS: "باخت", DRAW: "مساوی" }[fight.summary.result]
      }`,
    },
    {
      label: "رمز امشب همونیه که قبل از دعوا قولش رو داده بودیم",
      ok: revealed ? local.hashMatches : null,
      note: revealed ? undefined : "رمز شب بعد از تموم شدن همه‌ی دعواها باز می‌شه. فردا دوباره سر بزن.",
    },
    {
      label: "تاس دعوا از همون رمز و اسم دو طرف ساخته شده، نه دستی",
      ok: revealed ? local.seedMatches : null,
    },
  ];
  const allOk = checks.every((c) => c.ok === true);

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold tracking-tighter">چک کردن نتیجه</h1>
        <Button asChild variant="ghost" size="sm">
          <Link href={`/battle/result/${id}`}>
            <ArrowLeft /> نتیجه
          </Link>
        </Button>
      </header>

      <Card className="flex items-start gap-3 p-4">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-ice/30 bg-ice/10 text-ice">
          <ShieldCheck className="size-5" strokeWidth={1.5} />
        </span>
        <p className="text-sm leading-relaxed text-text-muted">
          {allOk
            ? "همه چی درسته. این دعوا دقیقاً همون‌طوری انجام شده که قوانین می‌گه و کسی دستش نزده."
            : "همون موتوری که سرور باهاش دعوا رو انجام می‌ده، الان روی گوشی خودت اجرا شد. اینجا می‌بینی نتیجه‌ها با هم می‌خونن یا نه."}
        </p>
      </Card>

      <Card className="p-4">
        <ul className="flex flex-col gap-3">
          {checks.map((c) => (
            <CheckRow key={c.label} c={c} />
          ))}
        </ul>
      </Card>

      <p className="break-all font-mono text-[10px] leading-relaxed text-text-muted/70" dir="ltr">
        seed {v.seed} · hash {v.secretHash ?? "-"}
      </p>
    </main>
  );
}
