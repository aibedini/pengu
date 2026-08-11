export class AdminApiError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = "AdminApiError";
  }
}

let stepUpHandler: (() => Promise<void>) | null = null;

export function registerStepUpHandler(handler: (() => Promise<void>) | null) {
  stepUpHandler = handler;
}

export async function adminRequest<T = void>(path: string, init: RequestInit = {}, retried = false): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(path, { ...init, headers, credentials: "include" });
  if (!response.ok) {
    let body: { code?: string; message?: string } = {};
    try { body = await response.json(); } catch { /* non-JSON error */ }
    const code = body.code ?? "ERROR";
    if (response.status === 403 && code === "STEP_UP_REQUIRED" && !retried && stepUpHandler) {
      await stepUpHandler();
      return adminRequest<T>(path, init, true);
    }
    throw new AdminApiError(response.status, code, body.message ?? `Request failed (${response.status})`);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

export function queryString(values: Record<string, unknown>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "" && value !== "ALL") query.set(key, String(value));
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}

export function json(method: string, body?: unknown, headers?: HeadersInit): RequestInit {
  return { method, headers, body: body === undefined ? undefined : JSON.stringify(body) };
}

export function idempotencyKey(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}
