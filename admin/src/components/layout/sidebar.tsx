"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, NAV_ITEMS } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";

/** The nav item for a path: the longest href that matches wins (/game vs /game/families). */
function activeHref(pathname: string): string | null {
  let best: string | null = null;
  for (const item of NAV_ITEMS) {
    const hrefs = [item.href, ...(item.children?.map((c) => c.href) ?? [])];
    for (const href of hrefs) {
      const hit = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
      if (hit && (!best || href.length > best.length)) best = item.href;
    }
  }
  return best;
}

export function Sidebar() {
  const pathname = usePathname();
  const { can } = useSession();
  const active = activeHref(pathname);

  return (
    <aside data-tour="sidebar" className="flex h-screen w-64 shrink-0 flex-col border-e bg-sidebar">
      <div className="flex h-14 items-center gap-2 px-4">
        <span className="text-lg">🐧</span>
        <div className="leading-tight">
          <div className="text-sm font-semibold">پنگو</div>
          <div className="text-[11px] text-muted-foreground">اتاق فرمان بازی</div>
        </div>
      </div>
      <Separator />
      <nav className="flex-1 space-y-4 overflow-y-auto px-2 py-3">
        {NAV_GROUPS.map((group) => {
          const items = group.items.filter((item) => can(item.permission));
          if (!items.length) return null;
          return (
            <div key={group.title}>
              <div className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground/70">{group.title}</div>
              <div className="space-y-0.5">
                {items.map((item) => {
                  const isActive = active === item.href;
                  const visibleChildren = item.children?.filter((c) => can(c.permission));
                  return (
                    <div key={item.href}>
                      <Link
                        href={item.href}
                        className={cn(
                          "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                          isActive
                            ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                            : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
                        )}
                      >
                        <item.icon className="size-4 shrink-0" />
                        {item.label}
                      </Link>
                      {isActive && visibleChildren?.length ? (
                        <div className="ms-7 mt-0.5 space-y-0.5 border-s ps-3">
                          {visibleChildren.map((child) => (
                            <Link
                              key={child.href}
                              href={child.href}
                              className={cn(
                                "block rounded-md px-2 py-1.5 text-[13px] transition-colors",
                                pathname === child.href ? "font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                              )}
                            >
                              {child.label}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
      <Separator />
      <div className="px-4 py-3 text-[11px] leading-relaxed text-muted-foreground">
        هر کاری این‌جا ثبت می‌شود و پاک‌شدنی نیست.
      </div>
    </aside>
  );
}
