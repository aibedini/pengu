"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bird, Home, Store, Swords, Trophy, Wallet } from "lucide-react";

import { cn } from "@/lib/utils";

const items = [
  { href: "/", label: "Home", icon: Home },
  { href: "/penguin", label: "Penguin", icon: Bird },
  { href: "/market", label: "Market", icon: Store },
  { href: "/battle", label: "Battle", icon: Swords },
  { href: "/leaderboard", label: "Rank", icon: Trophy },
  { href: "/wallet", label: "Wallet", icon: Wallet },
] as const;

/** Fixed mobile bottom nav. Hidden on the dev-only design lab. */
export function BottomNav() {
  const pathname = usePathname();
  if (pathname.startsWith("/design-lab")) return null;

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
    >
      <div className="mx-auto grid max-w-md grid-cols-6">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium uppercase tracking-[0.12em] transition-colors duration-200 ease-out-expo",
                active ? "text-ice" : "text-text-muted hover:text-text-primary"
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2 : 1.5} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
