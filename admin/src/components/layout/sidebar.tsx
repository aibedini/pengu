"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_ITEMS } from "@/lib/nav";
import { useSession } from "@/lib/session";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";

export function Sidebar() {
  const pathname = usePathname();
  const { can } = useSession();

  const items = NAV_ITEMS.filter((item) => can(item.permission));

  return (
    <aside className="flex h-screen w-60 shrink-0 flex-col border-r bg-sidebar">
      <div className="flex h-14 items-center gap-2 px-4">
        <span className="text-lg">🐧</span>
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight">Penguin World</div>
          <div className="text-[10px] uppercase tracking-widest text-muted-foreground">Operations Console</div>
        </div>
      </div>
      <Separator />
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
        {items.map((item) => {
          const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
          const visibleChildren = item.children?.filter((c) => can(c.permission));
          return (
            <div key={item.label}>
              <Link
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors",
                  active
                    ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                    : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground",
                )}
              >
                <item.icon className="size-4 shrink-0" />
                {item.label}
              </Link>
              {active && visibleChildren?.length ? (
                <div className="ml-7 mt-0.5 space-y-0.5 border-l pl-3">
                  {visibleChildren.map((child) => (
                    <Link
                      key={child.href}
                      href={child.href}
                      className={cn(
                        "block rounded-md px-2 py-1.5 text-[13px] transition-colors",
                        pathname === child.href
                          ? "font-medium text-foreground"
                          : "text-muted-foreground hover:text-foreground",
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
      </nav>
      <Separator />
      <div className="px-4 py-3 text-[10px] leading-relaxed text-muted-foreground">
        admin.penguinworld.example
        <br />
        All actions are audited.
      </div>
    </aside>
  );
}
