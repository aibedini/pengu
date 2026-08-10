"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { AdminRole, AdminSession } from "./types";
import { hasPermission, type Permission } from "./permissions";

/**
 * MOCK admin session — frontend stub for A0 until the backend's
 * WebAuthn/passkey auth lands (owned by Codex). The real flow:
 *   1. POST /admin/v1/auth/webauthn/challenge
 *   2. navigator.credentials.get() — passkey assertion
 *   3. POST /admin/v1/auth/webauthn/verify → short-lived HttpOnly cookie
 * Player sessions must never be accepted here.
 */

const SESSION_TTL_MS = 30 * 60 * 1000; // short-lived admin session

interface SessionContextValue {
  session: AdminSession | null;
  signIn: (displayName: string, role: AdminRole) => void;
  signOut: () => void;
  /** Dev-only role switcher to preview RBAC. Remove when real auth lands. */
  switchRole: (role: AdminRole) => void;
  can: (permission: Permission) => boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(null);

  const signIn = useCallback((displayName: string, role: AdminRole) => {
    const now = Date.now();
    setSession({
      adminId: "adm_local",
      displayName,
      role,
      authenticatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + SESSION_TTL_MS).toISOString(),
    });
  }, []);

  const signOut = useCallback(() => setSession(null), []);

  const switchRole = useCallback((role: AdminRole) => {
    setSession((s) => (s ? { ...s, role } : s));
  }, []);

  const can = useCallback(
    (permission: Permission) => (session ? hasPermission(session.role, permission) : false),
    [session],
  );

  const value = useMemo(
    () => ({ session, signIn, signOut, switchRole, can }),
    [session, signIn, signOut, switchRole, can],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}
