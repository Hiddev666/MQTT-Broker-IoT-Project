import { z } from 'zod';
import { NotificationPurpose } from './enums/index.js';
import { isoUtcStringSchema, jsonRecordSchema, uuidSchema } from './mqtt/envelope.js';
import { eventSanitizedFields, eventTypeSchema, type EventType } from './mqtt/events.js';

const SENSITIVE_KEY_PATTERN = /otp|password|secret|token|cookie|authorization|courierWhatsappNumber/i;
const OTP_STRING_PATTERN = /\b\d{6}\b/g;
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

const LOG_ENVELOPE_FIELDS = [
  'schemaVersion',
  'messageId',
  'deviceId',
  'transactionId',
  'sentAt',
  'type',
] as const;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERN.test(key);
}

function redactString(value: string): string {
  return value.replace(OTP_STRING_PATTERN, '[REDACTED]');
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactString(value);
  }

  if (Array.isArray(value)) {
    return value.map(sanitizeValue);
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !isSensitiveKey(key))
      .map(([key, nested]) => [key, sanitizeValue(nested)] as const);
    return Object.fromEntries(entries);
  }

  return value;
}

export function sanitizeEventPayload(eventType: EventType, payload: unknown): Record<string, unknown> {
  const parsed = jsonRecordSchema.safeParse(payload);
  if (!parsed.success) {
    return {};
  }

  const sanitized: Record<string, unknown> = {};
  for (const field of eventSanitizedFields[eventType]) {
    if (isSensitiveKey(field) || !Object.prototype.hasOwnProperty.call(parsed.data, field)) {
      continue;
    }
    sanitized[field] = sanitizeValue(parsed.data[field]);
  }
  return sanitized;
}

export function redactEventForLog(input: unknown): Record<string, unknown> {
  const parsed = jsonRecordSchema.safeParse(input);
  if (!parsed.success) {
    return { redacted: true };
  }

  const result: Record<string, unknown> = { redacted: true };
  for (const field of LOG_ENVELOPE_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(parsed.data, field)) {
      result[field] = sanitizeValue(parsed.data[field]);
    }
  }

  const type = eventTypeSchema.safeParse(parsed.data.type);
  if (type.success) {
    result.data = sanitizeEventPayload(type.data, parsed.data.data);
  }

  return result;
}

export function maskRecipient(recipient: string): string {
  const digits = recipient.replace(/\D/g, '');
  if (digits.length < 8) {
    return '[REDACTED]';
  }
  const prefixLength = Math.max(2, digits.length - 10);
  return `+${digits.slice(0, prefixLength)}****${digits.slice(-4)}`;
}

export function sanitizeLogContext(context: Record<string, unknown>): Record<string, unknown> {
  return sanitizeValue(context) as Record<string, unknown>;
}

export function findSensitiveKeys(input: unknown, path = '$'): string[] {
  if (Array.isArray(input)) {
    return input.flatMap((value, index) => findSensitiveKeys(value, `${path}[${index}]`));
  }

  if (input === null || typeof input !== 'object') {
    return [];
  }

  const found: string[] = [];
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const nextPath = `${path}.${key}`;
    if (isSensitiveKey(key)) {
      found.push(nextPath);
    }
    found.push(...findSensitiveKeys(value, nextPath));
  }
  return found;
}

export const otpCourierOutboxSchema = z
  .object({
    id: uuidSchema,
    deliveryId: uuidSchema,
    purpose: z.literal(NotificationPurpose.OTP_COURIER),
    recipientMasked: z.string().regex(/^(\+?\d{2,}\*{4}\d{4}|\[REDACTED\])$/),
    ciphertext: z.string().regex(BASE64_PATTERN).min(16),
    iv: z.string().regex(BASE64_PATTERN).min(12),
    authTag: z.string().regex(BASE64_PATTERN).min(16),
    expiresAt: isoUtcStringSchema,
    createdAt: isoUtcStringSchema,
  })
  .strict();

export type OtpCourierOutbox = z.infer<typeof otpCourierOutboxSchema>;
