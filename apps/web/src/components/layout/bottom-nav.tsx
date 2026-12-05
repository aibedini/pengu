"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Map as MapIcon, MessageCircle, Swords, Warehouse, Wallet } from "lucide-react";

import { getUnread } from "@/lib/api";
import { cn } from "@/lib/utils";
import { num } from "@/lib/fa";

const items = [
  { href: "/home", label: "خونه", icon: Home },
  { href: "/hideout", label: "مخفیگاه", icon: Warehouse },
  { href: "/city", label: "شهر", icon: MapIcon },
  { href: "/battle", label: "دعوا", icon: Swords },
  { href: "/messages", label: "پیام‌ها", icon: MessageCircle },
  { href: "/wallet", label: "کیف پول", icon: Wallet },
] as const;

const UNREAD_POLL_MS = 30_000;

/** Unread messages + notifications, polled while the tab is visible. */
function useUnreadCount(pathname: string) {
  const [count, setCount] = React.useState(0);
  React.useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const u = await getUnread();
        if (alive) setCount(u.messages + u.notifications);
      } catch {
        // signed out or offline: no badge
        if (alive) setCount(0);
      }
    };
    const frame = requestAnimationFrame(load);
    const id = setInterval(load, UNREAD_POLL_MS);
    return () => {
      alive = false;
      cancelAnimationFrame(frame);
      clearInterval(id);
    };
  }, [pathname]);
  return count;
}

/** Fixed mobile bottom nav. Hidden on the dev-only design lab and the landing page. */
export function BottomNav() {
  const pathname = usePathname();
  const unread = useUnreadCount(pathname);
  if (pathname.startsWith("/design-lab")) return null;

  return (
    <nav
      aria-label="منوی اصلی"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface/80 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl"
    >
      <div className="mx-auto grid max-w-md grid-cols-6">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname.startsWith(href);
          const badge = href === "/messages" && unread > 0 && !active;
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              aria-label={badge ? `${label}، ${num(unread)} پیام نخونده` : undefined}
              className={cn(
                "relative flex flex-col items-center gap-1 py-2.5 text-[10px] font-medium tracking-[0.12em] transition-colors duration-200 ease-out-expo",
                active ? "text-ice" : "text-text-muted hover:text-text-primary"
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2 : 1.5} />
              {label}
              {badge && (
                <span className="absolute top-1.5 start-1/2 ms-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-combat px-1 text-[9px] font-bold tabular-nums text-on-ice">
                  {unread > 9 ? "۹+" : num(unread)}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
