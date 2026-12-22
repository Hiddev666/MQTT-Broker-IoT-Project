import { z } from 'zod';
import {
  actuatorInferredDoorStates,
  completionSources,
  deliveryStatuses,
  type DeliveryStatus,
  doorStates,
  notificationPurposes,
  notificationStatuses,
  type NotificationStatus,
  scaleStates,
} from '../enums/index.js';
import { isoUtcStringSchema, jsonRecordSchema, uuidSchema } from '../mqtt/envelope.js';
import { deviceIdSchema } from '../mqtt/topics.js';

export const apiMetaSchema = z.record(z.string(), z.unknown());

export const apiSuccessEnvelopeSchema = z
  .object({
    data: z.unknown(),
    meta: apiMetaSchema.optional(),
  })
  .strict();

export const apiErrorEnvelopeSchema = z
  .object({
    error: z
      .object({
        code: z.string().min(1).max(80),
        message: z.string().min(1).max(300),
        details: z.unknown().optional(),
      })
      .strict(),
  })
  .strict();

export const loginRequestSchema = z
  .object({
    email: z.string().email(),
    password: z.string().min(8).max(200),
  })
  .strict();

export const authUserSchema = z
  .object({
    id: uuidSchema,
    email: z.string().email(),
    role: z.literal('OWNER'),
  })
  .strict();

const e164Pattern = /^\+?[1-9]\d{7,14}$/;

export const courierWhatsappNumberSchema = z
  .string()
  .regex(e164Pattern, 'courierWhatsappNumber must be a valid E.164 number');

export const createDeliveryRequestSchema = z
  .object({
    deviceId: deviceIdSchema,
    courierWhatsappNumber: courierWhatsappNumberSchema.optional(),
  })
  .strict();
export type CreateDeliveryRequest = z.infer<typeof createDeliveryRequestSchema>;

export const deliveryDtoSchema = z
  .object({
    id: uuidSchema,
    deviceId: deviceIdSchema,
    status: z.enum(deliveryStatuses),
    doorState: z.enum(doorStates),
    actuatorInferredDoorState: z.enum(actuatorInferredDoorStates),
    scaleState: z.enum(scaleStates),
    lockVerified: z.literal(false),
    completionSource: z.enum(completionSources).nullable(),
    weightGrams: z.number().finite().int().nonnegative().nullable(),
    createdAt: isoUtcStringSchema,
    expiresAt: isoUtcStringSchema.nullable(),
  })
  .strict();
export type DeliveryDto = z.infer<typeof deliveryDtoSchema>;

export const createDeliveryResponseSchema = deliveryDtoSchema.extend({
  otpCode: z.string().regex(/^\d{6}$/),
});
export type CreateDeliveryResponse = z.infer<typeof createDeliveryResponseSchema>;

export const manualCompleteRequestSchema = z
  .object({
    confirmPhysicalVerification: z.literal(true),
    reason: z.string().min(3).max(160).optional(),
  })
  .strict();

export const calibrationTareRequestSchema = z
  .object({
    confirmBoxEmpty: z.literal(true),
  })
  .strict();

export const calibrationFactorRequestSchema = z
  .object({
    calibrationFactor: z.number().finite().positive(),
    confirmCalibration: z.literal(true),
  })
  .strict();

export const actuatorTestRequestSchema = z
  .object({
    action: z.enum(['LOCK', 'UNLOCK']),
    confirmActuatorTest: z.literal(true),
    reason: z.string().trim().min(3).max(160).optional(),
  })
  .strict();
export type ActuatorTestRequest = z.infer<typeof actuatorTestRequestSchema>;

export const notificationDtoSchema = z
  .object({
    id: uuidSchema,
    deliveryId: uuidSchema,
    purpose: z.enum(notificationPurposes),
    status: z.enum(notificationStatuses),
    recipientMasked: z.string().min(1).max(40),
    retryCount: z.number().finite().int().nonnegative(),
    createdAt: isoUtcStringSchema,
  })
  .strict();
export type NotificationDto = z.infer<typeof notificationDtoSchema>;

const pageSchema = z
  .union([z.number().int().positive(), z.string().regex(/^\d+$/).transform(Number)])
  .default(1)
  .pipe(z.number().int().positive());

const pageSizeSchema = z
  .union([z.number().int().positive().max(100), z.string().regex(/^\d+$/).transform(Number)])
  .default(20)
  .pipe(z.number().int().positive().max(100));

export const paginationQuerySchema = z
  .object({
    page: pageSchema,
    pageSize: pageSizeSchema,
  })
  .strict();

export const notificationListQuerySchema = paginationQuerySchema.extend({
  purpose: z.enum(notificationPurposes).optional(),
});

export const apiEndpointNames = [
  'POST /auth/login',
  'POST /auth/logout',
  'GET /auth/me',
  'GET /dashboard/summary',
  'POST /deliveries',
  'GET /deliveries',
  'GET /deliveries/:id',
  'POST /deliveries/:id/cancel',
  'POST /deliveries/:id/manual-complete',
  'GET /devices',
  'GET /devices/:id',
  'POST /devices/:id/calibration/tare',
  'POST /devices/:id/calibration/factor',
  'POST /devices/:id/actuator-test',
  'GET /notifications',
  'POST /notifications/:id/retry',
] as const;
export type ApiEndpointName = (typeof apiEndpointNames)[number];

export type EffectiveStatus = DeliveryStatus | 'DELIVERED';

export function effectiveStatus(
  deliveryStatus: EffectiveStatus,
  notificationStatus: NotificationStatus | undefined,
): EffectiveStatus {
  if (deliveryStatus === 'COMPLETED' && notificationStatus === 'SENT') {
    return 'DELIVERED';
  }
  return deliveryStatus;
}

export const sanitizedEventPayloadSchema = jsonRecordSchema;
