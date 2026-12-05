"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Ghost, Swords, Ticket } from "lucide-react";
import { toast } from "sonner";

import { ApiError, getStreet, streetFight } from "@/lib/api";
import type { StreetBoard, StreetFightResult } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ErrorState } from "@/components/game/error-state";
import { LoadingState } from "@/components/game/loading-state";
import { ReplayPlayer } from "@/components/game/replay-player";
import { num, unlockText } from "@/lib/fa";

const resultWord = { WIN: "بردی", LOSS: "باختی", DRAW: "مساوی شد" } as const;
const resultBadge = { WIN: "success", LOSS: "combat", DRAW: "default" } as const;

export default function StreetPage() {
  const router = useRouter();
  const [board, setBoard] = React.useState<StreetBoard | null>(null);
  const [last, setLast] = React.useState<StreetFightResult | null>(null);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      setBoard(await getStreet());
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        router.replace("/dev-login");
        return;
      }
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK"));
    }
  }, [router]);

  React.useEffect(() => {
    const frame = requestAnimationFrame(() => load());
    return () => cancelAnimationFrame(frame);
  }, [load]);

  async function fight() {
    setBusy(true);
    try {
      const r = await streetFight();
      setLast(r);
      for (const k of r.unlocked ?? []) toast.success(unlockText[k].done);
      await load();
    } catch (err) {
      toast.error(err instanceof ApiError && err.status === 429 ? "بلیت‌های امروزت تموم شد. فردا دوباره بیا." : "یه مشکلی پیش اومد. دوباره امتحان کن.");
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <main className="flex flex-1 flex-col justify-center px-4 py-6">
        <ErrorState message={error.message} onRetry={load} />
      </main>
    );
  }
  if (!board) {
    return (
      <main className="flex flex-1 flex-col gap-4 px-4 py-6">
        <LoadingState rows={4} />
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-4 px-4 py-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tighter">دعوای کوچه</h1>
          <p className="text-xs text-text-muted">با «روح» یه بازیکن واقعی هم‌سطحت دعوا کن. سکه نداره، ماهی و امتیاز داره.</p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/battle">
            <Swords /> دعوا
          </Link>
        </Button>
      </header>

      <Card className="flex items-center gap-3 p-4">
        <Ticket className="size-5 text-ice" strokeWidth={1.5} />
        <p className="flex-1 text-sm">
          امروز {num(board.ticketsLeft)} از {num(board.ticketsMax)} بلیت داری
        </p>
        <Button disabled={busy || board.ticketsLeft <= 0} onClick={fight}>
          <Ghost /> بزن بریم
        </Button>
      </Card>
      <p className="text-xs text-text-muted">با نقشه‌ی ذخیره‌شده‌ات دعوا می‌کنی. برد ۱۵ ماهی، مساوی ۱۰، باخت ۵.</p>

      {last && (
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm">
              در برابر <span className="font-semibold">{last.ghost.username}</span> (سطح {num(last.ghost.level)})
            </p>
            <Badge variant={resultBadge[last.result]}>{resultWord[last.result]}</Badge>
          </div>
          <p className="text-xs text-text-muted">
            {num(last.fish)} ماهی و {num(last.xp)} امتیاز گرفتی
          </p>
          <ReplayPlayer events={last.events} result={last.result} />
        </Card>
      )}

      {board.recent.length > 0 && (
        <section aria-label="دعواهای اخیر" className="flex flex-col gap-2">
          <span className="text-[11px] font-medium tracking-[0.16em] text-text-muted">دعواهای اخیر</span>
          {board.recent.map((f) => (
            <Card key={f.id} className="flex items-center justify-between p-3 text-sm">
              <span>{f.ghostName}</span>
              <span className="flex items-center gap-2 text-xs text-text-muted">
                {num(f.fish)} ماهی
                <Badge variant={resultBadge[f.result]}>{resultWord[f.result]}</Badge>
              </span>
            </Card>
          ))}
        </section>
      )}
    </main>
  );
}
