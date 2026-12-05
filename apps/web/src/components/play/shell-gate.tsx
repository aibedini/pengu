"use client";

import Link from "next/link";
import { LogIn } from "lucide-react";

import { playText } from "@/lib/fa";
import { useShell } from "./shell-data";

/** Shows a sign-in card instead of the page when the session is gone. */
export function ShellGate({ children }: { children: React.ReactNode }) {
  const { error } = useShell();
  if (error === "signedOut") {
    return (
      <div className="mx-auto flex max-w-sm flex-col items-center gap-4 px-4 py-16 text-center">
        <p className="text-sm text-text-primary">{playText.signedOut}</p>
        <Link
          href="/welcome"
          className="flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-semibold text-on-gold"
        >
          <LogIn className="size-4" aria-hidden />
          {playText.signIn}
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}
