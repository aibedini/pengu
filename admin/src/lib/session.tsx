"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { AdminSession } from "./types";
import { hasPermission, type Permission } from "./permissions";
import { fetchAdminSession, logoutAdmin, stepUpWithPasskey } from "./auth";
import { registerStepUpHandler } from "./admin-api";

/**
 * Admin session backed by the real backend:
 *   GET  /admin/v1/auth/session  — resume session from the HttpOnly cookie
 *   POST /admin/v1/auth/logout   — revoke server-side
 * Login itself runs the WebAuthn ceremony on the login page (lib/auth.ts), which
 * calls back into signIn() with the session returned by the verify endpoint.
 */

interface SessionContextValue {
  /** null = not signed in; loading = session still being resumed. */
  session: AdminSession | null;
  loading: boolean;
  signIn: (session: AdminSession) => void;
  signOut: () => Promise<void>;
  can: (permission: Permission) => boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetchAdminSession()
      .then((resumed) => {
        if (!cancelled) setSession(resumed);
      })
      .catch(() => {
        // Backend unreachable — leave unauthenticated; the login page will surface
        // the error when the user tries to sign in.
        if (!cancelled) setSession(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    registerStepUpHandler(async () => {
      if (!window.confirm("Sensitive action: verify your passkey to continue.")) {
        throw new Error("Step-up verification cancelled.");
      }
      setSession(await stepUpWithPasskey());
    });
    return () => registerStepUpHandler(null);
  }, []);

  const signIn = useCallback((next: AdminSession) => {
    setSession(next);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutAdmin();
    } catch {
      // Best-effort: the cookie is cleared server-side anyway; clear local state.
    }
    setSession(null);
  }, []);

  const can = useCallback(
    (permission: Permission) => (session ? hasPermission(session.role, permission) : false),
    [session],
  );

  const value = useMemo(
    () => ({ session, loading, signIn, signOut, can }),
    [session, loading, signIn, signOut, can],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}
