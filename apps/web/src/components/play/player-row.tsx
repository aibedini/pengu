import Link from "next/link";

import type { HeadToHead, PlayerCard } from "@/lib/types";
import { districtName, friendsText as t } from "@/lib/fa";
import { cn } from "@/lib/utils";

/** One player line: name, active dot, level, league, district, family tag and a head-to-head. */
export function PlayerRow({ p, h2h, extra, children }: { p: PlayerCard; h2h?: HeadToHead; extra?: string; children?: React.ReactNode }) {
  return (
    <li className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3">
      <span className={cn("size-2.5 shrink-0 rounded-full", p.activeToday ? "bg-success" : "bg-border-strong")} title={p.activeToday ? t.activeToday : undefined} />
      <Link href={`/play/player/${encodeURIComponent(p.username)}`} className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">
          <bdi>{p.username}</bdi>
          {p.familyTag && <span className="ms-1 text-xs text-gold">[<bdi>{p.familyTag}</bdi>]</span>}
        </p>
        <p className="truncate text-xs text-text-muted">
          {t.level(p.level)} • {t.league(p.league, p.division)} • {districtName(p.districtName)}
        </p>
        {h2h && (h2h.wins + h2h.losses + h2h.draws > 0) && <p className="text-xs">{t.h2h(h2h.wins, h2h.losses, h2h.draws)}</p>}
        {extra && <p className="text-xs text-text-muted">{extra}</p>}
      </Link>
      {children}
    </li>
  );
}
