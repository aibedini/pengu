"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, KeyRound, LifeBuoy, LogOut } from "lucide-react";
import { useSession } from "@/lib/session";
import { ROLE_LABELS } from "@/lib/permissions";
import { num } from "@/lib/fa";
import { useTour } from "@/components/tour";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";

export function Topbar() {
  const { session, signOut } = useSession();
  const { startForPage, pageTour, start } = useTour();
  const router = useRouter();
  const [now] = useState(() => Date.now());
  if (!session) return null;

  const expiresInMin = Math.max(0, Math.round((new Date(session.expiresAt).getTime() - now) / 60000));

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <KeyRound className="size-3.5" />
        ورود با کلید عبور، {num(expiresInMin)} دقیقه‌ی دیگر خودکار بیرون می‌روید
      </div>
      <div className="flex items-center gap-2">
        <Button
          data-tour="help-button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => (pageTour ? startForPage() : start("welcome"))}
          title={pageTour ? `آموزش «${pageTour.title}»` : "آموزش شروع"}
        >
          <LifeBuoy className="size-3.5" />
          راهنمای این صفحه
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="gap-1.5" data-tour="role-badge">
                <Badge variant="secondary" className="text-[11px]">
                  {ROLE_LABELS[session.role] ?? session.role}
                </Badge>
                {session.displayName}
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {session.displayName}، {ROLE_LABELS[session.role] ?? session.role}
            </DropdownMenuLabel>
            <DropdownMenuItem onClick={() => start("welcome")}>
              <BookOpen className="me-2 size-3.5" />
              دور معرفی پنل از اول
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => router.push("/roles")}>
              <KeyRound className="me-2 size-3.5" />
              نقش من چه کارهایی می‌کند؟
            </DropdownMenuItem>
            <DropdownMenuItem
              onClick={() => {
                void signOut().then(() => router.push("/login"));
              }}
            >
              <LogOut className="me-2 size-3.5" />
              خروج
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
