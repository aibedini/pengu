"use client";

import Link from "next/link";
import { Bell, WifiOff } from "lucide-react";

import type { GoodKey } from "@/lib/types";
import { goodName, num, playText, rankName, short } from "@/lib/fa";
import { cn } from "@/lib/utils";
import { Art } from "./art";
import { useShell } from "./shell-data";

export const goodArt: Record<GoodKey, string> = {
  fish: "resources/fish",
  ice: "goods/ice",
  pearls: "goods/pearl",
  contraband: "goods/contraband",
  arms: "goods/arms",
};

/** One balance: artwork, bidi-isolated number, full value for screen readers. */
function Chip({
  art,
  label,
  value,
  tag,
  href,
}: {
  art: string;
  label: string;
  value: number | null;
  tag?: string;
  href?: string;
}) {
  const body = (
    <>
      <Art src={art} size={18} />
      {value === null ? (
        <span className="h-3 w-8 animate-pulse rounded bg-surface-elevated" />
      ) : (
        <bdi className="whitespace-nowrap text-[11px] font-semibold tabular-nums sm:text-xs">{short(value)}</bdi>
      )}
      {tag && (
        <span className="absolute -top-2 end-1 rounded bg-gold px-1 text-[9px] font-bold leading-4 text-on-gold">
          {tag}
        </span>
      )}
      <span className="sr-only">
        {label}: {value === null ? "…" : num(value)}
        {tag ? ` (${tag})` : ""}
      </span>
    </>
  );
  const cls =
    "relative flex min-h-9 min-w-14 flex-1 items-center justify-center gap-1 rounded-lg border border-border bg-background/60 px-1.5 text-xs text-text-primary";
  return href ? (
    <Link href={href} className={cn(cls, "hover:border-border-strong")}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}

/** Compact top HUD: avatar + level/XP, unread bell, and the resource row. */
export function Hud() {
  const { me, home, hideout, progress, unread, online } = useShell();
  const racket = hideout?.district.racket ?? null;
  const amount = (k: GoodKey) => hideout?.goods.find((g) => g.key === k)?.amount ?? 0;
  const unreadCount = unread ? unread.messages + unread.notifications : 0;
  const xpPct =
    progress && progress.nextLevelXp > progress.levelXp
      ? Math.min(100, Math.round(((progress.xp - progress.levelXp) / (progress.nextLevelXp - progress.levelXp)) * 100))
      : 100;

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/90 pt-[env(safe-area-inset-top)] backdrop-blur-xl">
      <div className="mx-auto flex max-w-3xl flex-col gap-2 px-4 py-2">
        <div className="flex items-center gap-3">
          <Link
            href="/play/profile"
            className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl"
            aria-label={me ? `${me.user.username}، ${progress ? playText.level(progress.level) : ""}` : undefined}
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-gold/40 bg-surface">
              <Art src={`ranks/${progress?.rank.key ?? "associate"}`} size={28} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex items-baseline gap-2 text-sm">
                {me ? (
                  <bdi className="truncate font-semibold text-text-primary">{me.user.username}</bdi>
                ) : (
                  <span className="h-3.5 w-20 animate-pulse rounded bg-surface-elevated" />
                )}
                {progress && (
                  <span className="shrink-0 text-xs text-text-muted">
                    {playText.level(progress.level)} · {rankName[progress.rank.key] ?? progress.rank.title}
                  </span>
                )}
              </span>
              <span
                className="block h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-surface-elevated"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={xpPct}
                aria-valuetext={
                  progress ? playText.xpLeft(progress.xp - progress.levelXp, progress.nextLevelXp - progress.levelXp) : undefined
                }
              >
                <span className="block h-full rounded-full bg-ice" style={{ inlineSize: `${xpPct}%` }} />
              </span>
            </span>
          </Link>
          <Link
            href="/play/notifications"
            aria-label={playText.unread(unreadCount)}
            className="relative flex size-11 items-center justify-center rounded-xl border border-border bg-surface text-text-primary hover:border-border-strong"
          >
            <Bell className="size-5" aria-hidden />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -end-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-combat px-1 text-[10px] font-bold tabular-nums text-white">
                {unreadCount > 9 ? "۹+" : num(unreadCount)}
              </span>
            )}
          </Link>
        </div>

        <div
          className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pt-1 [scrollbar-width:none] sm:gap-2 [&>*]:shrink-0 [&>*]:sm:min-w-20"
          role="group"
          aria-label={playText.resources}
        >
          <Chip art={goodArt.fish} label={goodName.fish} value={hideout ? amount("fish") : null} />
          {racket && <Chip art={goodArt[racket]} label={goodName[racket]} value={amount(racket)} />}
          <Chip art="resources/know_how" label={playText.knowhow} value={hideout ? hideout.knowhow.amount : null} />
          <Chip
            art="resources/coin"
            label={playText.coins}
            value={home ? home.balances.cashCoins : null}
            tag={home?.fakeMoneyMode ? playText.testMoney : undefined}
            href="/play/wallet"
          />
          <Chip art="resources/voucher" label={playText.vouchers} value={home ? home.balances.voucherCoins : null} />
        </div>
      </div>
      {!online && (
        <p role="status" className="flex items-center gap-2 bg-combat/15 px-4 py-2 text-xs text-text-primary">
          <WifiOff className="size-4 shrink-0 text-combat" aria-hidden />
          {playText.offline}
        </p>
      )}
    </header>
  );
}
