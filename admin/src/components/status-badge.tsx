import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  // user states
  ACTIVE: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  WAITLISTED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  INVITED: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  SUSPENDED: "border-red-500/40 bg-red-500/10 text-red-400",
  // severities
  CRITICAL: "border-red-500/40 bg-red-500/10 text-red-400",
  WARNING: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  INFO: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  // finance states
  CONFIRMED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  CREDITED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  COMPLETED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  PENDING_REVIEW: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  VERIFYING: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  REQUESTED: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  REJECTED: "border-red-500/40 bg-red-500/10 text-red-400",
  FAILED: "border-red-500/40 bg-red-500/10 text-red-400",
  CANCELLED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  // fight pipeline
  NOT_STARTED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  LOCKING: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  MATCHMAKING: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  SIMULATING: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  SETTLING: "border-violet-500/40 bg-violet-500/10 text-violet-400",
  // config / system states
  DRAFT: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  PUBLISHED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  SUPERSEDED: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  PAUSED: "border-red-500/40 bg-red-500/10 text-red-400",
  RUNNING: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  OK: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  // misc
  WIN: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  LOSS: "border-red-500/40 bg-red-500/10 text-red-400",
  DRAW: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  OPERATIONAL: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  DEGRADED: "border-amber-500/40 bg-amber-500/10 text-amber-400",
  OUTAGE: "border-red-500/40 bg-red-500/10 text-red-400",
  WAITING: "border-zinc-500/40 bg-zinc-500/10 text-zinc-400",
  EXPIRED: "border-red-500/40 bg-red-500/10 text-red-400",
  DETECTED: "border-sky-500/40 bg-sky-500/10 text-sky-400",
  APPROVED: "border-emerald-500/40 bg-emerald-500/10 text-emerald-400",
  BROADCAST: "border-violet-500/40 bg-violet-500/10 text-violet-400",
};

export function StatusBadge({ value, className }: { value: string; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-mono text-[10px] tracking-wide", TONE[value] ?? TONE.INFO, className)}>
      {value.replace(/_/g, " ")}
    </Badge>
  );
}
