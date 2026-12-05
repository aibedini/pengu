import { Crown, Flame } from "lucide-react";

import { cn } from "@/lib/utils";

/** Leaderboard row — self row highlighted with the ice accent. */
export function LeaderboardRow({
  rank,
  username,
  combatRating,
  winStreak = 0,
  isSelf = false,
  className,
}: {
  rank: number;
  username: string;
  combatRating: number;
  winStreak?: number;
  isSelf?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors duration-200 ease-out-expo",
        isSelf
          ? "border-ice/40 bg-ice/5"
          : "border-transparent hover:bg-surface-elevated",
        className
      )}
    >
      <span
        className={cn(
          "flex w-8 shrink-0 items-center justify-center font-display text-sm font-semibold tabular-nums",
          rank === 1 ? "text-legendary" : "text-text-muted"
        )}
      >
        {rank === 1 ? <Crown className="size-4" strokeWidth={1.5} /> : `#${rank}`}
      </span>

      <span
        className={cn(
          "min-w-0 flex-1 truncate text-sm",
          isSelf ? "font-semibold text-ice" : "text-text-primary"
        )}
      >
        {username}
        {isSelf && <span className="ms-1.5 text-xs text-text-muted">(خودت)</span>}
      </span>

      {winStreak >= 2 && (
        <span className="inline-flex shrink-0 items-center gap-0.5 text-xs tabular-nums text-combat">
          <Flame className="size-3" />
          {winStreak}
        </span>
      )}

      <span className="shrink-0 font-display text-sm font-semibold tabular-nums text-text-primary">
        {combatRating}
      </span>
    </div>
  );
}
