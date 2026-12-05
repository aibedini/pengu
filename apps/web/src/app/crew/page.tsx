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

const jobs: { key: CrewJob; label: string; hint: string; icon: typeof Fish }[] = [
  { key: "fishers", label: "Fishers", hint: "+3 fish per hour each", icon: Fish },
  { key: "runners", label: "Runners", hint: "+2 district good per hour each", icon: Truck },
  { key: "accountants", label: "Accountants", hint: "+1 know-how per hour each", icon: Calculator },
  { key: "muscle", label: "Muscle", hint: "Raid rivals and defend the hideout", icon: Shield },
  { key: "lookouts", label: "Lookouts", hint: "Scout rival hideouts, catch their spies", icon: Eye },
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
      setError(err instanceof ApiError ? err : new ApiError(0, "NETWORK", "Could not reach the hideout."));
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
      toast.error(err instanceof ApiError ? err.message : "Something went wrong");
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
          <h1 className="font-display text-2xl font-bold tracking-tighter">CREW</h1>
          <p className="text-xs text-text-muted">
            {hideout.name} · {hideout.district.name}
          </p>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/hideout">
            <Warehouse /> Hideout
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
              {crew.total}/{crew.cap} penguins
            </p>
            <p className="text-xs text-text-muted">{crew.idle} without a job · housing grows with headquarters</p>
          </div>
        </div>
        <Progress value={crew.cap > 0 ? (crew.total / crew.cap) * 100 : 0} />
        <div className="flex items-center gap-2 text-xs">
          <Smile className="size-4 text-text-muted" />
          <span className="tabular-nums">Morale {crew.morale}%</span>
          <span className="text-text-muted">
            · speakeasy, headquarters and district works raise it; a crowded hideout lowers it
          </span>
        </div>
      </Card>

      <section aria-label="Hire" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">Hire</span>
        <Card className="flex flex-col gap-3 p-4">
          <div className="flex items-center gap-2">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={Math.max(1, room)}
              value={hire}
              onChange={(e) => setHire(e.target.value)}
              aria-label="Penguins to hire"
            />
            <Button
              disabled={busy || hireN < 1 || hireN > room || hireN * crew.hireFish > fish}
              onClick={() => run(() => hireCrew(hireN), `${hireN} penguins hired`)}
            >
              <Plus /> Hire
            </Button>
          </div>
          <p className="text-xs text-text-muted tabular-nums">
            {crew.hireFish} fish each · {hireN * crew.hireFish} fish for {hireN} · room for {Math.max(0, room)} more
          </p>
          {crew.idle > 0 && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => run(() => dismissCrew(crew.idle), "Idle crew sent home")}
            >
              Send {crew.idle} idle home
            </Button>
          )}
        </Card>
      </section>

      <section aria-label="Jobs" className="flex flex-col gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.16em] text-text-muted">
          Jobs · {idle} free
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
                  {j.key === "runners" ? `+2 ${racket.label.toLowerCase()} per hour each` : j.hint}
                </p>
              </div>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`Fewer ${j.label}`}
                disabled={busy || n <= 0}
                onClick={() => setDraft({ ...draft, [j.key]: n - 1 })}
              >
                <Minus />
              </Button>
              <span className="w-8 text-center font-display text-sm tabular-nums">{n}</span>
              <Button
                size="icon-sm"
                variant="secondary"
                aria-label={`More ${j.label}`}
                disabled={busy || idle <= 0}
                onClick={() => setDraft({ ...draft, [j.key]: n + 1 })}
              >
                <Plus />
              </Button>
            </Card>
          );
        })}
        <div className="flex items-center justify-between gap-3">
          {changed ? <Badge variant="ice">Not saved</Badge> : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={!changed || busy} onClick={() => setDraft({ ...crew.jobs })}>
              Reset
            </Button>
            <Button size="sm" disabled={!changed || busy || idle < 0} onClick={() => run(() => assignCrew(draft), "Jobs saved")}>
              Save jobs
            </Button>
          </div>
        </div>
      </section>
    </main>
  );
}
