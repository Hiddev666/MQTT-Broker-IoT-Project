import { z } from 'zod';
import {
  actuatorCommandStates,
  actuatorInferredDoorStates,
  calibrationStatuses,
  CompletionSource,
  deviceConnectionStatuses,
  deviceStates,
  doorStates,
  scaleStates,
} from '../enums/index.js';
import { isoUtcStringSchema, mqttEnvelopeBaseSchema, uuidSchema } from './envelope.js';
import type { TopicSuffix } from './topics.js';

const otpVerifyRequestDataSchema = z
  .object({
    otpCode: z.string().regex(/^\d{6}$/, 'OTP must be exactly 6 digits'),
    inputSource: z.enum(['KEYPAD', 'DASHBOARD']).default('KEYPAD'),
  })
  .strict();

const accessAckDataSchema = z
  .object({
    commandId: uuidSchema,
    accepted: z.boolean(),
    state: z.enum(deviceStates),
    reason: z.string().max(120).optional(),
  })
  .strict();

const doorStateDataSchema = z
  .object({
    doorState: z.enum(doorStates),
    source: z.enum(['REED', 'UNKNOWN']),
    stable: z.boolean(),
  })
  .strict()
  .refine((data) => data.source !== 'UNKNOWN' || data.doorState === 'UNKNOWN', {
    message: 'without a reed switch doorState must be UNKNOWN',
  });

const actuatorInferredStateDataSchema = z
  .object({
    actuatorInferredDoorState: z.enum(actuatorInferredDoorStates),
    lockActuatorState: z.enum(actuatorCommandStates),
    lockVerified: z.literal(false),
  })
  .strict()
  .superRefine((data, context) => {
    if (
      data.actuatorInferredDoorState === 'INFERRED_OPEN' &&
      data.lockActuatorState !== 'UNLOCK_COMMAND_APPLIED'
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'INFERRED_OPEN requires UNLOCK_COMMAND_APPLIED',
      });
    }
    if (
      data.actuatorInferredDoorState === 'INFERRED_CLOSED' &&
      data.lockActuatorState !== 'LOCK_COMMAND_APPLIED'
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'INFERRED_CLOSED requires LOCK_COMMAND_APPLIED',
      });
    }
  });

const scaleReadingDataSchema = z
  .object({
    scaleState: z.enum(scaleStates),
    weightGrams: z.number().finite().int().nonnegative(),
    stable: z.boolean(),
    rawValue: z.number().finite().optional(),
    capacityGrams: z.number().finite().int().positive().default(20000),
  })
  .strict();

const finishRequestDataSchema = z
  .object({
    requestId: uuidSchema,
    weightGrams: z.number().finite().int().positive(),
    weightStable: z.literal(true),
    scaleState: z.enum(scaleStates),
    doorState: z.literal('UNKNOWN'),
    actuatorInferredDoorState: z.enum(actuatorInferredDoorStates),
    overload: z.literal(false),
  })
  .strict()
  .refine((data) => data.scaleState === 'READY', {
    message: 'finish request requires READY scale state',
  });

const deliveryCompletedDataSchema = z
  .object({
    requestId: uuidSchema,
    finalWeightGrams: z.number().finite().int().positive(),
    weightStable: z.literal(true),
    doorState: z.literal('UNKNOWN'),
    actuatorInferredDoorState: z.literal('INFERRED_CLOSED'),
    lockActuatorState: z.literal('LOCK_COMMAND_APPLIED'),
    lockVerified: z.literal(false),
    completionSource: z.literal(CompletionSource.SOLENOID_INFERRED),
  })
  .strict();

const deviceHealthDataSchema = z
  .object({
    connection: z.enum(deviceConnectionStatuses),
    deviceState: z.enum(deviceStates),
    uptimeSeconds: z.number().finite().int().nonnegative(),
    rssiDbm: z.number().finite().int().optional(),
    firmwareVersion: z.string().min(1).max(64),
  })
  .strict();

const syncRequestDataSchema = z
  .object({
    reason: z.enum(['BOOT', 'RECONNECT', 'MANUAL']),
    lastMessageId: uuidSchema.optional(),
  })
  .strict();

const calibrationResultDataSchema = z
  .object({
    requestId: uuidSchema,
    status: z.enum(calibrationStatuses),
    scaleState: z.enum(scaleStates),
    calibrationFactor: z.number().finite().positive().optional(),
    message: z.string().max(160).optional(),
  })
  .strict();

export const eventTypes = [
  'otp.verify-request',
  'access.ack',
  'door.state',
  'actuator.inferred-state',
  'scale.reading',
  'delivery.finish-request',
  'delivery.completed',
  'device.health',
  'sync.request',
  'maintenance.calibration-result',
] as const;

export type EventType = (typeof eventTypes)[number];
export const eventTypeSchema = z.enum(eventTypes);

export const eventTopicSuffix: Readonly<Record<EventType, TopicSuffix>> = {
  'otp.verify-request': 'events/otp/verify-request',
  'access.ack': 'events/access/ack',
  'door.state': 'events/door/state',
  'actuator.inferred-state': 'events/actuator/inferred-state',
  'scale.reading': 'events/scale/reading',
  'delivery.finish-request': 'events/delivery/finish-request',
  'delivery.completed': 'events/delivery/completed',
  'device.health': 'events/device/health',
  'sync.request': 'commands/sync/request',
  'maintenance.calibration-result': 'events/maintenance/calibration-result',
};

export const eventSanitizedFields: Readonly<Record<EventType, readonly string[]>> = {
  'otp.verify-request': ['transactionId', 'inputSource'],
  'access.ack': ['commandId', 'accepted', 'state', 'reason'],
  'door.state': ['doorState', 'source', 'stable'],
  'actuator.inferred-state': ['actuatorInferredDoorState', 'lockActuatorState', 'lockVerified'],
  'scale.reading': ['scaleState', 'weightGrams', 'stable', 'capacityGrams'],
  'delivery.finish-request': [
    'requestId',
    'weightGrams',
    'weightStable',
    'scaleState',
    'doorState',
    'actuatorInferredDoorState',
    'overload',
  ],
  'delivery.completed': [
    'requestId',
    'finalWeightGrams',
    'weightStable',
    'doorState',
    'actuatorInferredDoorState',
    'lockActuatorState',
    'lockVerified',
    'completionSource',
  ],
  'device.health': ['connection', 'deviceState', 'uptimeSeconds', 'rssiDbm', 'firmwareVersion'],
  'sync.request': ['reason', 'lastMessageId'],
  'maintenance.calibration-result': ['requestId', 'status', 'scaleState', 'calibrationFactor', 'message'],
};

export const mqttEventSchema = z.discriminatedUnion('type', [
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('otp.verify-request'),
    data: otpVerifyRequestDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('access.ack'),
    data: accessAckDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('door.state'),
    data: doorStateDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('actuator.inferred-state'),
    data: actuatorInferredStateDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('scale.reading'),
    data: scaleReadingDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('delivery.finish-request'),
    data: finishRequestDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('delivery.completed'),
    data: deliveryCompletedDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('device.health'),
    data: deviceHealthDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('sync.request'),
    data: syncRequestDataSchema,
  }),
  mqttEnvelopeBaseSchema.extend({
    type: z.literal('maintenance.calibration-result'),
    data: calibrationResultDataSchema,
  }),
]);

export type MqttEvent = z.infer<typeof mqttEventSchema>;

export function parseMqttEvent(input: unknown): MqttEvent {
  return mqttEventSchema.parse(input);
}

export function isKnownEventType(value: string): value is EventType {
  return eventTypeSchema.safeParse(value).success;
}

export const completedEventReceivedAtSchema = isoUtcStringSchema;
