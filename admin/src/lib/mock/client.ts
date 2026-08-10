import type { AuditEvent, SensitiveActionPayload } from "../types";

/**
 * Mock /admin/v1/ client.
 *
 * Every function here maps 1:1 to a future backend endpoint. When Codex's
 * backend lands, replace the internals with real fetch() calls to /admin/v1/
 * and delete the mock data module. Page components must never import mock
 * data directly — only this module.
 */

const LATENCY_MS = 120;

function delay<T>(value: T, ms = LATENCY_MS): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// In-memory audit trail for the mock session (append-only).
const auditLog: AuditEvent[] = [];

let auditSeq = 1000;

/**
 * Record an audit event for a sensitive action, mirroring the backend's
 * immutable audit log. In the real backend this is written transactionally
 * with the mutation; it can never be edited or deleted via the UI.
 */
export function recordAudit(input: {
  adminId: string;
  adminName: string;
  action: string;
  targetType: string;
  targetId: string;
  payload: SensitiveActionPayload;
}): AuditEvent {
  if (!input.payload.reason?.trim()) {
    throw new ApiError(400, "A reason is required for sensitive actions.");
  }
  const event: AuditEvent = {
    id: `aud_local_${auditSeq++}`,
    adminId: input.adminId,
    adminName: input.adminName,
    action: input.action,
    targetType: input.targetType,
    targetId: input.targetId,
    reason: input.payload.reason,
    reference: input.payload.reference ?? null,
    requestId: `req_local_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: new Date().toISOString(),
  };
  auditLog.unshift(event);
  return event;
}

export function getLocalAuditLog(): AuditEvent[] {
  return [...auditLog];
}

export { delay, ApiError as MockApiError };
