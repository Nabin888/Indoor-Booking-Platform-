import type { Prisma } from '@prisma/client';

export type AuditEntry = {
  actorType: 'admin' | 'system' | 'user' | 'payment-provider';
  actorId: string;
  action: string;
  entityType?: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  requestId?: string;
};
const SENSITIVE = /pass|secret|token|hash|recovery|mfa|otp|signature|credential|storageKey/i;
/** Removes anything credential-like before it reaches the append-only log. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  if (typeof value === 'object') {
    if (depth > 4) return '[nested]';
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, v]) => [
        key,
        SENSITIVE.test(key) ? '[redacted]' : redact(v, depth + 1),
      ]),
    );
  }
  if (typeof value === 'string' && value.length > 2000) return `${value.slice(0, 2000)}…`;
  return value;
}
const json = (value: unknown) =>
  value === undefined ? undefined : (redact(value) as Prisma.InputJsonValue);

/** Call inside the transaction that makes the change, so the record and the change commit together. */
export function audit(tx: Prisma.TransactionClient, entry: AuditEntry) {
  return tx.auditEvent.create({
    data: {
      actorType: entry.actorType,
      actorId: entry.actorId,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId,
      before: json(entry.before),
      after: json(entry.after),
      reason: entry.reason?.slice(0, 1000),
      requestId: entry.requestId,
    },
  });
}
