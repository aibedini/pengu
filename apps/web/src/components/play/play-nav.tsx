"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Map as MapIcon, Menu, Store, Swords, Warehouse, type LucideIcon } from "lucide-react";

import { playText } from "@/lib/fa";
import { cn } from "@/lib/utils";

interface NavItem {
  key: keyof typeof playText.nav;
  href: string;
  icon: LucideIcon;
  /** Other /play paths that light this tab. */
  match: string[];
}

const items: NavItem[] = [
  { key: "safehouse", href: "/play", icon: Warehouse, match: ["/play/building", "/play/queue"] },
  { key: "city", href: "/play/city", icon: MapIcon, match: ["/play/district", "/play/godfather"] },
  { key: "market", href: "/play/market", icon: Store, match: ["/play/trade", "/play/night-market"] },
  { key: "battle", href: "/play/battle", icon: Swords, match: ["/play/street", "/play/war", "/play/penguin", "/play/season"] },
  { key: "more", href: "/play/more", icon: Menu, match: [] },
];

function activeKey(pathname: string): NavItem["key"] {
  if (pathname === "/play") return "safehouse";
  for (const it of items) {
    if (it.href !== "/play" && (pathname === it.href || pathname.startsWith(`${it.href}/`))) return it.key;
    if (it.match.some((m) => pathname === m || pathname.startsWith(`${m}/`))) return it.key;
  }
  return "more";
}

/** Five tabs: bottom bar on phones and tablets, a side rail from 1024px. */
export function PlayNav() {
  const pathname = usePathname();
  const active = activeKey(pathname);
  return (
    <nav
      aria-label={playText.navLabel}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:inset-y-0 lg:start-0 lg:end-auto lg:w-24 lg:border-t-0 lg:border-e lg:pb-0"
    >
      <ul className="mx-auto grid max-w-3xl grid-cols-5 gap-1 px-2 py-1.5 lg:mt-24 lg:grid-cols-1 lg:gap-2 lg:px-2">
        {items.map(({ key, href, icon: Icon }) => {
          const on = key === active;
          return (
            <li key={key}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn(
                  "flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-medium transition-colors duration-200 ease-out-expo lg:min-h-16",
                  on
                    ? "bg-ice/12 text-ice ring-1 ring-ice/40"
                    : "text-text-muted hover:bg-surface-elevated hover:text-text-primary"
                )}
              >
                <Icon className="size-5" strokeWidth={on ? 2.2 : 1.6} aria-hidden />
                {playText.nav[key]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
