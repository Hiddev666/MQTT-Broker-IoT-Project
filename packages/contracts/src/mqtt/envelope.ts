import { z } from 'zod';
import { deviceIdSchema } from './topics.js';

export const SCHEMA_VERSION = 1 as const;

export const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    'must be an RFC 4122 UUID',
  );

const ISO_UTC_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const isoUtcStringSchema = z
  .string()
  .refine((value) => ISO_UTC_PATTERN.test(value) && !Number.isNaN(Date.parse(value)), {
    message: 'must be an ISO-8601 UTC timestamp with milliseconds',
  });

export const jsonRecordSchema = z.record(z.string(), z.unknown());

const nullableTransactionIdSchema = z.preprocess(
  (value) => (value === '' ? null : value),
  uuidSchema.nullable(),
);

export const mqttEnvelopeBaseSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    messageId: uuidSchema,
    deviceId: deviceIdSchema,
    transactionId: nullableTransactionIdSchema,
    sentAt: isoUtcStringSchema,
    type: z.string().min(1),
    data: jsonRecordSchema,
  })
  .strict();

export type MqttEnvelopeBase = z.infer<typeof mqttEnvelopeBaseSchema>;

export function parseJsonRecord(value: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(value);
  return jsonRecordSchema.parse(parsed);
}

export function serverReceivedAt(now: Date = new Date()): string {
  return now.toISOString();
}
