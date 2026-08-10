"use client";

import { useRouter } from "next/navigation";
import { ChevronsUpDown, LogOut, KeyRound } from "lucide-react";
import { useSession } from "@/lib/session";
import { ROLE_LABELS } from "@/lib/permissions";
import type { AdminRole } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";

const ROLES: AdminRole[] = [
  "SUPER_ADMIN",
  "OPERATIONS_ADMIN",
  "FINANCE_ADMIN",
  "RISK_ADMIN",
  "CONTENT_ADMIN",
  "READ_ONLY",
];

export function Topbar() {
  const { session, signOut, switchRole } = useSession();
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
        {/* Dev-only role preview switcher — remove when real RBAC auth lands */}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="gap-1.5">
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {session.role}
                </Badge>
                {session.displayName}
                <ChevronsUpDown className="size-3.5 opacity-60" />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuLabel className="text-xs text-muted-foreground">
              Dev role preview (mock auth)
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {ROLES.map((role) => (
              <DropdownMenuItem key={role} onClick={() => switchRole(role)}>
                {ROLE_LABELS[role]}
                <span className="ml-auto font-mono text-[10px] text-muted-foreground">{role}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                signOut();
                router.push("/login");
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
