import type { AdminSession } from "./types";
import {
  assertWithPasskey,
  createWithPasskey,
  serializeCredential,
  toAssertionOptions,
  toCreationOptions,
} from "./webauthn";

const ADMIN_HANDLE_KEY = "pengu_admin_handle";

/**
 * Real /admin/v1 auth client (WebAuthn + HttpOnly session cookie).
 *
 * All requests are same-origin through the Next dev proxy (next.config.ts) and
 * carry credentials so the `pengu_admin_session` cookie is sent automatically.
 *
 * Auth flow (matches apps/api/internal/httpapi/admin_auth.go):
 *   1. POST /admin/v1/auth/webauthn/challenge   { handle, purpose } → { ceremonyId, publicKey }
 *   2. navigator.credentials.get(publicKey)     (browser passkey ceremony)
 *   3. POST /admin/v1/auth/webauthn/verify      X-Ceremony-ID + assertion → session + cookie
 */

export class AdminApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, {
    ...init,
    headers,
    credentials: "include",
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    let code = "ERROR";
    try {
      const body = (await res.json()) as { code?: string; message?: string };
      code = body.code ?? code;
      message = body.message ?? message;
    } catch {
      // non-JSON error body — keep defaults
    }
    throw new AdminApiError(res.status, `${code}: ${message}`);
  }
  return res;
}

/** POST /admin/v1/auth/webauthn/challenge */
async function requestChallenge(
  handle: string,
  purpose: "LOGIN" | "STEP_UP",
  enrollmentToken?: string,
): Promise<{ ceremonyId: string; publicKey: Record<string, unknown> }> {
  const res = await adminFetch("/admin/v1/auth/webauthn/challenge", {
    method: "POST",
    body: JSON.stringify({ handle, purpose, enrollmentToken }),
  });
  return (await res.json()) as { ceremonyId: string; publicKey: Record<string, unknown> };
}

/** POST /admin/v1/auth/webauthn/verify */
async function verifyAssertion(
  ceremonyId: string,
  credential: PublicKeyCredential,
): Promise<AdminSession> {
  const res = await adminFetch("/admin/v1/auth/webauthn/verify", {
    method: "POST",
    headers: { "X-Ceremony-ID": ceremonyId },
    body: JSON.stringify(serializeCredential(credential)),
  });
  return (await res.json()) as AdminSession;
}

/** Full passkey login ceremony. Returns the session from the backend. */
export async function loginWithPasskey(handle: string): Promise<AdminSession> {
  const normalized = handle.trim().toLowerCase();
  const { ceremonyId, publicKey } = await requestChallenge(normalized, "LOGIN");
  const assertion = await assertWithPasskey(toAssertionOptions(publicKey));
  const session = await verifyAssertion(ceremonyId, assertion);
  sessionStorage.setItem(ADMIN_HANDLE_KEY, normalized);
  return session;
}

/** Refreshes the current session's step-up timestamp with the same passkey. */
export async function stepUpWithPasskey(): Promise<AdminSession> {
  const handle = sessionStorage.getItem(ADMIN_HANDLE_KEY);
  if (!handle) throw new AdminApiError(401, "Sign in again before approving this action.");
  const { ceremonyId, publicKey } = await requestChallenge(handle, "STEP_UP");
  const assertion = await assertWithPasskey(toAssertionOptions(publicKey));
  return verifyAssertion(ceremonyId, assertion);
}

/** POST /admin/v1/auth/webauthn/register/challenge + create + verify (first-time enrollment). */
export async function enrollWithPasskey(
  handle: string,
  enrollmentToken: string,
): Promise<void> {
  const res = await adminFetch("/admin/v1/auth/webauthn/register/challenge", {
    method: "POST",
    body: JSON.stringify({ handle, purpose: "REGISTER", enrollmentToken }),
  });
  const { ceremonyId, publicKey } = (await res.json()) as {
    ceremonyId: string;
    publicKey: Record<string, unknown>;
  };
  const credential = await createWithPasskey(toCreationOptions(publicKey));
  const verifyRes = await adminFetch("/admin/v1/auth/webauthn/register/verify", {
    method: "POST",
    headers: { "X-Ceremony-ID": ceremonyId },
    body: JSON.stringify(serializeCredential(credential)),
  });
  if (!verifyRes.ok) {
    throw new AdminApiError(verifyRes.status, "Passkey enrollment failed.");
  }
}

/** GET /admin/v1/auth/session → AdminSession or null when unauthenticated. */
export async function fetchAdminSession(): Promise<AdminSession | null> {
  try {
    const res = await adminFetch("/admin/v1/auth/session");
    return (await res.json()) as AdminSession;
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) return null;
    throw err;
  }
}

/** POST /admin/v1/auth/logout */
export async function logoutAdmin(): Promise<void> {
  await adminFetch("/admin/v1/auth/logout", { method: "POST" });
  sessionStorage.removeItem(ADMIN_HANDLE_KEY);
}
