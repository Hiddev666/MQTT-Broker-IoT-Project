import { z } from 'zod';
import { accessRejectReasons, commandActions, deviceStates } from '../enums/index.js';
import { isoUtcStringSchema, mqttEnvelopeBaseSchema, uuidSchema } from './envelope.js';
import type { TopicSuffix } from './topics.js';

export const mqttCommandBaseSchema = mqttEnvelopeBaseSchema.extend({
  commandId: uuidSchema,
  expiresAt: isoUtcStringSchema,
});

const accessGrantDataSchema = z
  .object({
    action: z.literal('UNLOCK'),
    grantedAt: isoUtcStringSchema,
    graceSeconds: z.number().finite().int().positive(),
  })
  .strict();

const accessRejectDataSchema = z
  .object({
    reason: z.enum(accessRejectReasons),
    remainingAttempts: z.number().finite().int().nonnegative(),
  })
  .strict();

const finishResultDataSchema = z
  .object({
    requestId: uuidSchema,
    accepted: z.boolean(),
    reason: z.string().max(160).optional(),
  })
  .strict()
  .refine((data) => data.accepted || Boolean(data.reason), {
    message: 'rejected finish result must include a reason',
  });

const syncResponseDataSchema = z
  .object({
    syncedAt: isoUtcStringSchema,
    deviceState: z.enum(deviceStates),
    activeTransactionId: uuidSchema.nullable(),
    serverTime: isoUtcStringSchema,
  })
  .strict();

const calibrationDataSchema = z
  .object({
    requestId: uuidSchema,
    action: z.enum(['TARE', 'SET_CALIBRATION_FACTOR']),
    calibrationFactor: z.number().finite().positive().optional(),
  })
  .strict()
  .refine((data) => data.action !== 'SET_CALIBRATION_FACTOR' || data.calibrationFactor !== undefined, {
    message: 'SET_CALIBRATION_FACTOR requires calibrationFactor',
  });

const actuatorTestDataSchema = z
  .object({
    requestId: uuidSchema,
    action: z.enum(['LOCK', 'UNLOCK']),
    reason: z.string().max(160).optional(),
  })
  .strict();

export const commandTypes = [
  'access.grant',
  'access.reject',
  'delivery.finish-result',
  'sync.response',
  'maintenance.calibration',
  'maintenance.actuator-test',
] as const;

export type CommandType = (typeof commandTypes)[number];
export const commandTypeSchema = z.enum(commandTypes);

export const commandActionSchema = z.enum(commandActions);

export const commandTopicSuffix: Readonly<Record<CommandType, TopicSuffix>> = {
  'access.grant': 'commands/access/grant',
  'access.reject': 'commands/access/reject',
  'delivery.finish-result': 'commands/delivery/finish-result',
  'sync.response': 'commands/sync/response',
  'maintenance.calibration': 'commands/maintenance/calibration',
  'maintenance.actuator-test': 'commands/maintenance/actuator-test',
};

export const mqttCommandSchema = z.discriminatedUnion('type', [
  mqttCommandBaseSchema.extend({
    type: z.literal('access.grant'),
    data: accessGrantDataSchema,
  }),
  mqttCommandBaseSchema.extend({
    type: z.literal('access.reject'),
    data: accessRejectDataSchema,
  }),
  mqttCommandBaseSchema.extend({
    type: z.literal('delivery.finish-result'),
    data: finishResultDataSchema,
  }),
  mqttCommandBaseSchema.extend({
    type: z.literal('sync.response'),
    data: syncResponseDataSchema,
  }),
  mqttCommandBaseSchema.extend({
    type: z.literal('maintenance.calibration'),
    data: calibrationDataSchema,
  }),
  mqttCommandBaseSchema.extend({
    type: z.literal('maintenance.actuator-test'),
    data: actuatorTestDataSchema,
  }),
]);

export type MqttCommand = z.infer<typeof mqttCommandSchema>;

export function parseMqttCommand(input: unknown): MqttCommand {
  return mqttCommandSchema.parse(input);
}

export function isCommandExpired(command: Pick<MqttCommand, 'expiresAt'>, now: Date = new Date()): boolean {
  return Date.parse(command.expiresAt) <= now.getTime();
}

export function isKnownCommandType(value: string): value is CommandType {
  return commandTypeSchema.safeParse(value).success;
}
