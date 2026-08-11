"use client";

import { useRouter } from "next/navigation";
import { LogOut, KeyRound } from "lucide-react";
import { useSession } from "@/lib/session";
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
  const router = useRouter();
  if (!session) return null;

  const expiresInMin = Math.max(0, Math.round((new Date(session.expiresAt).getTime() - Date.now()) / 60000));

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b px-4">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <KeyRound className="size-3.5" />
        Passkey session · expires in {expiresInMin} min
      </div>
      <div className="flex items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="gap-1.5">
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {session.role}
                </Badge>
                {session.displayName}
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              {session.displayName} · {session.role}
            </DropdownMenuLabel>
            <DropdownMenuItem
              onClick={() => {
                void signOut().then(() => router.push("/login"));
              }}
            >
              <LogOut className="mr-2 size-3.5" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}

