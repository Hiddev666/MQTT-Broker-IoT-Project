import {
  Prisma,
  PrismaClient,
  CommandType as DbCommandType,
  DeliveryStatus as DbDeliveryStatus,
} from '@prisma/client';
import {
  AccessRejectReason,
  AuditAction,
  ActuatorInferredDoorState,
  CompletionSource,
  DeliveryStatus,
  NotificationPurpose,
  SCHEMA_VERSION,
  commandTopicSuffix,
  deviceTopic,
  parseMqttCommand,
  sanitizeLogContext,
  type MqttCommand,
} from '@smartbox/contracts';
import { Errors } from '../errors.js';
import { safeEqualHex, uuid } from '../domain/crypto.js';
import { ACTIVE_DELIVERY_STATUSES, assertDeliveryTransition } from '../domain/state.js';
import type {
  ApplyCalibrationResultInput,
  BackendRepository,
  CancelDeliveryInput,
  CommandOutboxRecord,
  CompleteDeliveryInput,
  CreateDeliveryInput,
  DeliveryRecord,
  DeviceEventRecord,
  DeviceRecord,
  EnqueueActuatorTestInput,
  EnqueueCalibrationInput,
  ListPageInput,
  ManualCompleteInput,
  NotificationRecord,
  RecordEventInput,
  RecordEventResult,
  RetryNotificationInput,
  SessionRecord,
  UpdateDeviceStateInput,
  UserRecord,
  VerifyOtpInput,
  VerifyOtpResult,
} from '../types.js';

function iso(value: Date): string {
  return value.toISOString();
}

function jsonRecord(value: Prisma.JsonValue): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function toUser(row: {
  id: string;
  email: string;
  passwordHash: string;
  role: string;
  createdAt: Date;
}): UserRecord {
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.passwordHash,
    role: 'OWNER',
    createdAt: iso(row.createdAt),
  };
}

function toSession(row: {
  id: string;
  tokenHash: string;
  userId: string;
  expiresAt: Date;
  createdAt: Date;
}): SessionRecord {
  return {
    id: row.id,
    tokenHash: row.tokenHash,
    userId: row.userId,
    expiresAt: iso(row.expiresAt),
    createdAt: iso(row.createdAt),
  };
}

function toDevice(row: Prisma.DeviceGetPayload<{}>): DeviceRecord {
  return {
    id: row.id,
    deviceCode: row.deviceCode,
    active: row.active,
    connection: row.connection === 'online' ? 'online' : 'offline',
    deviceState: row.deviceState,
    doorState: row.doorState,
    actuatorInferredDoorState: row.actuatorInferredDoorState,
    lockActuatorState: row.lockActuatorState,
    scaleState: row.scaleState,
    lastWeightGrams: row.lastWeightGrams,
    lastWeightAt: row.lastWeightAt ? iso(row.lastWeightAt) : null,
    lockVerified: row.lockVerified,
    calibrationFactor: row.calibrationFactor,
    firmwareVersion: row.firmwareVersion,
    lastHealthAt: row.lastHealthAt ? iso(row.lastHealthAt) : null,
    version: row.version,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toDelivery(row: Prisma.DeliveryGetPayload<{}>): DeliveryRecord {
  return {
    id: row.id,
    deviceId: row.deviceId,
    status: row.status,
    doorState: row.doorState,
    actuatorInferredDoorState: row.actuatorInferredDoorState,
    actuatorInferredDoorStateAtCompletion: row.actuatorInferredDoorStateAtCompletion,
    scaleState: row.scaleState,
    lockVerified: row.lockVerified,
    completionSource: row.completionSource,
    courierWhatsappNumber: row.courierWhatsappNumber,
    otpHash: row.otpHash,
    otpAttemptCount: row.otpAttemptCount,
    otpExpiresAt: iso(row.otpExpiresAt),
    otpUsedAt: row.otpUsedAt ? iso(row.otpUsedAt) : null,
    otpLockedUntil: row.otpLockedUntil ? iso(row.otpLockedUntil) : null,
    accessGrantedAt: row.accessGrantedAt ? iso(row.accessGrantedAt) : null,
    weightGrams: row.weightGrams,
    finalWeightGrams: row.finalWeightGrams,
    version: row.version,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toEvent(row: Prisma.DeviceEventGetPayload<{}>): DeviceEventRecord {
  return {
    id: row.id,
    messageId: row.messageId,
    deviceId: row.deviceId,
    deliveryId: row.deliveryId,
    topic: row.topic,
    type: row.type,
    requestId: row.requestId,
    schemaVersion: row.schemaVersion,
    receivedAt: iso(row.receivedAt),
    payloadSanitized: jsonRecord(row.payloadSanitized),
  };
}

function toNotification(row: Prisma.NotificationGetPayload<{}>): NotificationRecord {
  return {
    id: row.id,
    deliveryId: row.deliveryId,
    purpose: row.purpose,
    status: row.status,
    recipient: row.recipient,
    recipientMasked: row.recipientMasked,
    ciphertext: row.ciphertext,
    iv: row.iv,
    authTag: row.authTag,
    payloadExpiresAt: row.payloadExpiresAt ? iso(row.payloadExpiresAt) : null,
    retryCount: row.retryCount,
    lastError: row.lastError,
    sentAt: row.sentAt ? iso(row.sentAt) : null,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toCommand(row: Prisma.CommandOutboxGetPayload<{}>): CommandOutboxRecord {
  return {
    id: row.id,
    commandId: row.commandId,
    deviceId: row.deviceId,
    deliveryId: row.deliveryId,
    requestId: row.requestId,
    type: parseMqttCommand(jsonRecord(row.payload)).type,
    topic: row.topic,
    qos: row.qos === 1 ? 1 : 0,
    retained: false,
    payload: parseMqttCommand(jsonRecord(row.payload)),
    status: row.status.toLowerCase() as CommandOutboxRecord['status'],
    attempts: row.attempts,
    expiresAt: iso(row.expiresAt),
    publishedAt: row.publishedAt ? iso(row.publishedAt) : null,
    lastError: row.lastError,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function commandTypeToDb(type: CommandOutboxRecord['type']): DbCommandType {
  const mapping: Record<CommandOutboxRecord['type'], DbCommandType> = {
    'access.grant': 'ACCESS_GRANT',
    'access.reject': 'ACCESS_REJECT',
    'delivery.finish-result': 'DELIVERY_FINISH_RESULT',
    'sync.response': 'SYNC_RESPONSE',
    'maintenance.calibration': 'MAINTENANCE_CALIBRATION',
    'maintenance.actuator-test': 'MAINTENANCE_ACTUATOR_TEST',
  };
  return mapping[type];
}

function redactedError(error: string): string | null {
  const value = sanitizeLogContext({ error }).error;
  return typeof value === 'string' ? value : null;
}

function isPrismaUniqueError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

const CONFLICTING_STATUSES: DbDeliveryStatus[] = [
  'ACCESS_GRANTED',
  'DOOR_OPEN',
  'FINISH_REQUESTED',
  'WAITING_DOOR_CLOSE',
  'LOCKING',
];

export class PrismaBackendRepository implements BackendRepository {
  private readonly client: PrismaClient;

  constructor(clientOrUrl: PrismaClient | string = new PrismaClient()) {
    this.client = typeof clientOrUrl === 'string' ? new PrismaClient({ datasourceUrl: clientOrUrl }) : clientOrUrl;
  }

  async healthCheck(): Promise<boolean> {
    await this.client.$queryRaw`SELECT 1`;
    return true;
  }

  async findOwnerByEmail(email: string): Promise<UserRecord | null> {
    const row = await this.client.user.findUnique({ where: { email } });
    return row ? toUser(row) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const row = await this.client.user.findUnique({ where: { id } });
    return row ? toUser(row) : null;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: string): Promise<void> {
    await this.client.session.create({
      data: { userId, tokenHash, expiresAt: new Date(expiresAt) },
    });
  }

  async getSession(tokenHash: string): Promise<SessionRecord | null> {
    const row = await this.client.session.findUnique({ where: { tokenHash } });
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    return toSession(row);
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.client.session.deleteMany({ where: { tokenHash } });
  }

  async findDeviceByCode(deviceCode: string): Promise<DeviceRecord | null> {
    const row = await this.client.device.findUnique({ where: { deviceCode } });
    return row ? toDevice(row) : null;
  }

  async findDeviceById(id: string): Promise<DeviceRecord | null> {
    const row = await this.client.device.findUnique({ where: { id } });
    return row ? toDevice(row) : null;
  }

  async listDevices(): Promise<DeviceRecord[]> {
    const rows = await this.client.device.findMany({ orderBy: { deviceCode: 'asc' } });
    return rows.map(toDevice);
  }

  async updateDeviceState(input: UpdateDeviceStateInput): Promise<void> {
    const data: Prisma.DeviceUpdateManyMutationInput = {
      lastHealthAt: new Date(input.receivedAt),
      updatedAt: new Date(input.receivedAt),
      version: { increment: 1 },
    };
    if (input.connection !== undefined) data.connection = input.connection;
    if (input.deviceState !== undefined) data.deviceState = input.deviceState;
    if (input.scaleState !== undefined) data.scaleState = input.scaleState;
    if (input.lastWeightGrams !== undefined) data.lastWeightGrams = input.lastWeightGrams;
    if (input.lastWeightAt !== undefined) data.lastWeightAt = input.lastWeightAt ? new Date(input.lastWeightAt) : null;
    if (input.actuatorInferredDoorState !== undefined) {
      data.actuatorInferredDoorState = input.actuatorInferredDoorState;
    }
    if (input.lockActuatorState !== undefined) data.lockActuatorState = input.lockActuatorState;
    if (input.firmwareVersion !== undefined) data.firmwareVersion = input.firmwareVersion;

    await this.client.device.updateMany({
      where: {
        id: input.deviceId,
        ...(input.version !== undefined ? { version: input.version } : {}),
      },
      data,
    });
  }

  async applyCalibrationResult(input: ApplyCalibrationResultInput): Promise<void> {
    const data: Prisma.DeviceUpdateManyMutationInput = {
      scaleState: input.scaleState,
      lastHealthAt: new Date(input.receivedAt),
      updatedAt: new Date(input.receivedAt),
      version: { increment: 1 },
    };
    if (input.status === 'SUCCESS' && input.calibrationFactor !== null) {
      data.calibrationFactor = input.calibrationFactor;
    }
    await this.client.device.updateMany({
      where: {
        id: input.deviceId,
        ...(input.version !== undefined ? { version: input.version } : {}),
      },
      data,
    });
  }

  async getDelivery(id: string): Promise<DeliveryRecord | null> {
    const row = await this.client.delivery.findUnique({ where: { id } });
    return row ? toDelivery(row) : null;
  }

  async listDeliveries(input: ListPageInput): Promise<DeliveryRecord[]> {
    const createdAt: Prisma.DateTimeFilter = {};
    if (input.from) createdAt.gte = new Date(input.from);
    if (input.to) createdAt.lte = new Date(input.to);
    const rows = await this.client.delivery.findMany({
      where: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.deviceId ? { deviceId: input.deviceId } : {}),
        ...(input.from || input.to ? { createdAt } : {}),
      },
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    });
    return rows.map(toDelivery);
  }

  async countDeliveries(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number> {
    const createdAt: Prisma.DateTimeFilter = {};
    if (input.from) createdAt.gte = new Date(input.from);
    if (input.to) createdAt.lte = new Date(input.to);
    return this.client.delivery.count({
      where: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.deviceId ? { deviceId: input.deviceId } : {}),
        ...(input.from || input.to ? { createdAt } : {}),
      },
    });
  }

  async countActiveDeliveries(deviceId?: string): Promise<number> {
    return this.client.delivery.count({
      where: {
        status: { in: CONFLICTING_STATUSES },
        ...(deviceId ? { deviceId } : {}),
      },
    });
  }

  async countDeliveriesByStatus(status: DeliveryStatus, since?: string): Promise<number> {
    return this.client.delivery.count({
      where: {
        status,
        ...(since ? { createdAt: { gte: new Date(since) } } : {}),
      },
    });
  }

  async createDelivery(input: CreateDeliveryInput): Promise<DeliveryRecord> {
    try {
      return await this.client.$transaction(async (tx) => {
        const device = await tx.device.findUnique({ where: { id: input.deviceId } });
        if (!device || !device.active) {
          throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
        }

        const busy = await tx.delivery.findFirst({
          where: { deviceId: device.id, status: { in: CONFLICTING_STATUSES } },
        });
        if (busy) throw Errors.conflict('DEVICE_BUSY', 'Device has another active transaction');

        await tx.delivery.updateMany({
          where: { deviceId: device.id, status: DeliveryStatus.OTP_ISSUED },
          data: { status: DeliveryStatus.CANCELLED, updatedAt: new Date(), version: { increment: 1 } },
        });

        const delivery = await tx.delivery.create({
          data: {
            id: input.id,
            deviceId: device.id,
            status: DeliveryStatus.OTP_ISSUED,
            doorState: 'UNKNOWN',
            actuatorInferredDoorState: 'UNKNOWN',
            scaleState: device.scaleState,
            lockVerified: false,
            courierWhatsappNumber: input.courierWhatsappNumber,
            otpHash: input.otpHash,
            otpExpiresAt: new Date(input.otpExpiresAt),
          },
        });

        if (input.notification) {
          await tx.notification.create({
            data: {
              deliveryId: delivery.id,
              purpose: NotificationPurpose.OTP_COURIER,
              status: 'PENDING',
              recipient: input.courierWhatsappNumber,
              recipientMasked: input.notification.recipientMasked,
              ciphertext: input.notification.encryptedPayload.ciphertext,
              iv: input.notification.encryptedPayload.iv,
              authTag: input.notification.encryptedPayload.authTag,
              payloadExpiresAt: new Date(input.notification.expiresAt),
            },
          });
        }

        await tx.auditLog.create({
          data: {
            action: AuditAction.OTP_CREATED,
            actorUserId: input.audit.actorUserId,
            deliveryId: delivery.id,
            deviceId: device.id,
            details: input.audit.details as Prisma.InputJsonValue,
          },
        });

        return toDelivery(delivery);
      });
    } catch (error) {
      if (isPrismaUniqueError(error)) {
        throw Errors.conflict('DEVICE_BUSY', 'Device has another active transaction');
      }
      throw error;
    }
  }

  async verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    return this.client.$transaction(async (tx) => {
      let deliveryRow;
      if (input.transactionId) {
        deliveryRow = await tx.delivery.findUnique({ where: { id: input.transactionId } });
      } else {
        // Pre-grant flow: device submits OTP without knowing delivery id; resolve active delivery for device.
        const rows = await tx.delivery.findMany({
          where: { deviceId: input.deviceId, status: { in: ACTIVE_DELIVERY_STATUSES as DbDeliveryStatus[] } },
          orderBy: { createdAt: 'desc' },
          take: 2,
        });
        if (rows.length === 1) {
          deliveryRow = rows[0];
        } else if (rows.length > 1) {
          // Ambiguous (should not happen due to unique active constraint) - reject safely.
          return { ok: false, reason: AccessRejectReason.TRANSACTION_MISMATCH, remainingAttempts: 0, delivery: null, command: null };
        } else {
          deliveryRow = null;
        }
      }
      if (!deliveryRow) {
        return this.rejectOtpInTx(tx, input, AccessRejectReason.NO_ACTIVE_TRANSACTION, 0, null);
      }
      const delivery = toDelivery(deliveryRow);
      const device = await tx.device.findUnique({ where: { id: delivery.deviceId } });
      if (!device || !device.active) {
        return this.rejectOtpInTx(tx, input, AccessRejectReason.DEVICE_NOT_READY, delivery.otpAttemptCount, delivery);
      }
      if (input.deviceId !== delivery.deviceId) {
        return this.rejectOtpInTx(tx, input, AccessRejectReason.TRANSACTION_MISMATCH, delivery.otpAttemptCount, delivery);
      }

      if (delivery.status === DeliveryStatus.OTP_ISSUED && Date.parse(delivery.otpExpiresAt) <= Date.parse(input.now)) {
        await tx.delivery.update({
          where: { id: delivery.id },
          data: { status: DeliveryStatus.EXPIRED, updatedAt: new Date(input.now), version: { increment: 1 } },
        });
        return this.rejectOtpInTx(tx, input, AccessRejectReason.EXPIRED_OTP, delivery.otpAttemptCount, delivery);
      }

      if (delivery.status !== DeliveryStatus.OTP_ISSUED) {
        const reason =
          delivery.status === DeliveryStatus.LOCKED_OUT
            ? AccessRejectReason.OTP_LOCKED_OUT
            : delivery.otpUsedAt
              ? AccessRejectReason.OTP_ALREADY_USED
              : AccessRejectReason.NO_ACTIVE_TRANSACTION;
        return this.rejectOtpInTx(tx, input, reason, delivery.otpAttemptCount, delivery);
      }

      if (delivery.otpLockedUntil && Date.parse(delivery.otpLockedUntil) > Date.parse(input.now)) {
        return this.rejectOtpInTx(tx, input, AccessRejectReason.OTP_LOCKED_OUT, delivery.otpAttemptCount, delivery);
      }

      if (delivery.otpAttemptCount >= input.policy.maxAttempts) {
        await tx.delivery.update({
          where: { id: delivery.id },
          data: {
            status: DeliveryStatus.LOCKED_OUT,
            otpLockedUntil: new Date(Date.parse(input.now) + input.policy.lockoutSeconds * 1000),
            updatedAt: new Date(input.now),
            version: { increment: 1 },
          },
        });
        return this.rejectOtpInTx(tx, input, AccessRejectReason.OTP_LOCKED_OUT, delivery.otpAttemptCount, delivery);
      }

      const candidateHash = input.verifyCandidate(delivery.id);
      if (!safeEqualHex(delivery.otpHash, candidateHash)) {
        const attempts = delivery.otpAttemptCount + 1;
        const lockedOut = attempts >= input.policy.maxAttempts;
        await tx.delivery.update({
          where: { id: delivery.id, version: delivery.version },
          data: {
            otpAttemptCount: { increment: 1 },
            ...(lockedOut
              ? {
                  status: DeliveryStatus.LOCKED_OUT,
                  otpLockedUntil: new Date(Date.parse(input.now) + input.policy.lockoutSeconds * 1000),
                }
              : {}),
            updatedAt: new Date(input.now),
            version: { increment: 1 },
          },
        });
        const reason = lockedOut ? AccessRejectReason.OTP_LOCKED_OUT : AccessRejectReason.INVALID_OTP;
        return this.rejectOtpInTx(
          tx,
          input,
          reason,
          Math.max(0, input.policy.maxAttempts - attempts),
          delivery,
        );
      }

      assertDeliveryTransition(delivery.status, DeliveryStatus.ACCESS_GRANTED);
      const updated = await tx.delivery.update({
        where: { id: delivery.id, version: delivery.version },
        data: {
          status: DeliveryStatus.ACCESS_GRANTED,
          otpUsedAt: new Date(input.now),
          accessGrantedAt: new Date(input.now),
          updatedAt: new Date(input.now),
          version: { increment: 1 },
        },
      });

      const command = await this.createCommandInTx(tx, {
        deviceId: delivery.deviceId,
        deliveryId: delivery.id,
        requestId: null,
        type: 'access.grant',
        expiresAt: input.command.expiresAt,
        now: input.now,
        payload: {
          schemaVersion: SCHEMA_VERSION,
          messageId: input.command.messageId,
          deviceId: delivery.deviceId,
          transactionId: delivery.id,
          sentAt: input.command.sentAt,
          type: 'access.grant',
          commandId: input.command.commandId,
          expiresAt: input.command.expiresAt,
          data: {
            action: 'UNLOCK',
            grantedAt: input.now,
            graceSeconds: input.command.graceSeconds,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          action: AuditAction.OTP_VERIFIED,
          actorUserId: input.audit.actorUserId,
          deliveryId: delivery.id,
          deviceId: delivery.deviceId,
          details: input.audit.details as Prisma.InputJsonValue,
        },
      });

      return { ok: true, delivery: toDelivery(updated), command };
    });
  }

  private async rejectOtpInTx(
    tx: Prisma.TransactionClient,
    input: VerifyOtpInput,
    reason: (typeof AccessRejectReason)[keyof typeof AccessRejectReason],
    remainingAttempts: number,
    delivery: DeliveryRecord | null,
  ): Promise<VerifyOtpResult> {
    if (!delivery) return { ok: false, reason, remainingAttempts, delivery: null, command: null };

    const command = await this.createCommandInTx(tx, {
      deviceId: input.deviceId,
      deliveryId: delivery.id,
      requestId: null,
      type: 'access.reject',
      expiresAt: input.command.expiresAt,
      now: input.now,
      payload: {
        schemaVersion: SCHEMA_VERSION,
        messageId: input.command.messageId,
        deviceId: input.deviceId,
        transactionId: delivery.id,
        sentAt: input.command.sentAt,
        type: 'access.reject',
        commandId: uuid(),
        expiresAt: input.command.expiresAt,
        data: { reason, remainingAttempts },
      },
    });

    return { ok: false, reason, remainingAttempts, delivery: toDeliveryPrepared(delivery), command };
  }

  private async createCommandInTx(
    tx: Prisma.TransactionClient,
    input: {
      deviceId: string;
      deliveryId: string | null;
      requestId: string | null;
      type: CommandOutboxRecord['type'];
      payload: MqttCommand;
      expiresAt: string;
      now: string;
    },
  ): Promise<CommandOutboxRecord> {
    const device = await tx.device.findUnique({ where: { id: input.deviceId } });
    const mqttDeviceId = device?.deviceCode ?? input.deviceId;
    const payload = { ...input.payload, deviceId: mqttDeviceId } as MqttCommand;
    const row = await tx.commandOutbox.create({
      data: {
        commandId: input.payload.commandId,
        deviceId: input.deviceId,
        deliveryId: input.deliveryId,
        requestId: input.requestId,
        type: commandTypeToDb(input.type),
        topic: deviceTopic(mqttDeviceId, commandTopicSuffix[input.type]),
        qos: 1,
        retained: false,
        payload: payload as unknown as Prisma.InputJsonValue,
        status: 'PENDING',
        expiresAt: new Date(input.expiresAt),
      },
    });
    return toCommand(row);
  }

  async cancelDelivery(input: CancelDeliveryInput): Promise<DeliveryRecord | null> {
    const existing = await this.client.delivery.findUnique({ where: { id: input.deliveryId } });
    if (!existing || existing.status !== DeliveryStatus.OTP_ISSUED) return null;

    return this.client.$transaction(async (tx) => {
      const updated = await tx.delivery.update({
        where: { id: input.deliveryId },
        data: {
          status: DeliveryStatus.CANCELLED,
          version: { increment: 1 },
          updatedAt: new Date(input.now),
        },
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.DELIVERY_CANCELLED,
          actorUserId: input.actorUserId,
          deliveryId: updated.id,
          deviceId: updated.deviceId,
          details: input.details as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return toDelivery(updated);
    });
  }

  async recordEvent(input: RecordEventInput): Promise<RecordEventResult> {
    try {
      const row = await this.client.deviceEvent.create({
        data: {
          messageId: input.messageId,
          deviceId: input.deviceId,
          deliveryId: input.deliveryId,
          topic: input.topic,
          type: input.type,
          requestId: input.requestId,
          schemaVersion: input.schemaVersion,
          receivedAt: new Date(input.receivedAt),
          payloadSanitized: input.payloadSanitized as Prisma.InputJsonValue,
        },
      });
      return { duplicate: false, event: toEvent(row) };
    } catch (error) {
      if (!isPrismaUniqueError(error)) throw error;
      const existing = await this.client.deviceEvent.findFirst({
        where: input.requestId
          ? { OR: [{ messageId: input.messageId }, { requestId: input.requestId, type: input.type }] }
          : { messageId: input.messageId },
      });
      if (!existing) throw error;
      return { duplicate: true, event: toEvent(existing) };
    }
  }

  async markFinishFlow(input: {
    deliveryId: string;
    requestId: string;
    finalWeightGrams: number;
    actuatorInferredDoorState: ActuatorInferredDoorState;
    now: string;
  }): Promise<DeliveryRecord | null> {
    return this.client.$transaction(async (tx) => {
      const existing = await tx.delivery.findUnique({ where: { id: input.deliveryId } });
      if (!existing) return null;
      if (existing.status === DeliveryStatus.COMPLETED) return toDelivery(existing);
      if (existing.status === DeliveryStatus.WAITING_DOOR_CLOSE || existing.status === DeliveryStatus.LOCKING) {
        return toDelivery(existing);
      }

      let status: DeliveryStatus = existing.status as DeliveryStatus;
      let version = existing.version;
      const bump = async (to: DeliveryStatus) => {
        assertDeliveryTransition(status, to);
        status = to;
        version += 1;
      };
      if (status === DeliveryStatus.ACCESS_GRANTED) await bump(DeliveryStatus.DOOR_OPEN);
      if (status === DeliveryStatus.DOOR_OPEN) await bump(DeliveryStatus.FINISH_REQUESTED);
      if (status === DeliveryStatus.FINISH_REQUESTED) await bump(DeliveryStatus.WAITING_DOOR_CLOSE);

      const updated = await tx.delivery.update({
        where: { id: existing.id, version: existing.version },
        data: {
          status,
          weightGrams: input.finalWeightGrams,
          finalWeightGrams: input.finalWeightGrams,
          actuatorInferredDoorState: input.actuatorInferredDoorState,
          doorState: 'UNKNOWN',
          lockVerified: false,
          version,
          updatedAt: new Date(input.now),
        },
      });

      return toDelivery(updated);
    });
  }

  async completeDelivery(input: CompleteDeliveryInput): Promise<DeliveryRecord | null> {
    const existing = await this.client.delivery.findUnique({ where: { id: input.deliveryId } });
    if (!existing) return null;
    if (existing.status === DeliveryStatus.COMPLETED) return toDelivery(existing);
    if (input.source === CompletionSource.SOLENOID_INFERRED && !input.q15RiskAccepted) return null;
    if (input.source === CompletionSource.DEVICE_EVENT) return null;

    return this.client.$transaction(async (tx) => {
      const current = await tx.delivery.findUnique({ where: { id: input.deliveryId } });
      if (!current) return null;
      if (current.status === DeliveryStatus.COMPLETED) return toDelivery(current);

      let status: DeliveryStatus = current.status as DeliveryStatus;
      let version = current.version;
      const bump = async (to: DeliveryStatus) => {
        assertDeliveryTransition(status, to);
        status = to;
        version += 1;
      };
      if (status === DeliveryStatus.ACCESS_GRANTED) await bump(DeliveryStatus.DOOR_OPEN);
      if (status === DeliveryStatus.DOOR_OPEN) await bump(DeliveryStatus.FINISH_REQUESTED);
      if (status === DeliveryStatus.FINISH_REQUESTED) await bump(DeliveryStatus.WAITING_DOOR_CLOSE);
      assertDeliveryTransition(status, DeliveryStatus.COMPLETED);

      const updated = await tx.delivery.update({
        where: { id: current.id, version: current.version },
        data: {
          status: DeliveryStatus.COMPLETED,
          completionSource: input.source,
          actuatorInferredDoorStateAtCompletion: input.actuatorInferredDoorState,
          actuatorInferredDoorState: input.actuatorInferredDoorState,
          doorState: 'UNKNOWN',
          lockVerified: false,
          finalWeightGrams: input.finalWeightGrams,
          weightGrams: input.finalWeightGrams,
          version: version + 1,
          updatedAt: new Date(input.now),
        },
      });

      await this.upsertNotificationInTx(tx, input.deliveryId, NotificationPurpose.DELIVERY_RECEIVED, input.notification, input.now);
      await tx.auditLog.create({
        data: {
          action: AuditAction.MANUAL_COMPLETE,
          actorUserId: input.audit.actorUserId,
          deliveryId: updated.id,
          deviceId: updated.deviceId,
          details: { ...input.audit.details, source: input.source } as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return toDelivery(updated);
    });
  }

  async manualCompleteDelivery(input: ManualCompleteInput): Promise<DeliveryRecord | null> {
    const existing = await this.client.delivery.findUnique({ where: { id: input.deliveryId } });
    if (!existing) return null;
    if (existing.status === DeliveryStatus.COMPLETED) return toDelivery(existing);
    assertDeliveryTransition(existing.status, DeliveryStatus.COMPLETED);

    return this.client.$transaction(async (tx) => {
      const updated = await tx.delivery.update({
        where: { id: input.deliveryId, version: existing.version },
        data: {
          status: DeliveryStatus.COMPLETED,
          completionSource: CompletionSource.MANUAL_ADMIN,
          actuatorInferredDoorStateAtCompletion: 'UNKNOWN',
          actuatorInferredDoorState: 'UNKNOWN',
          doorState: 'UNKNOWN',
          lockVerified: false,
          version: { increment: 1 },
          updatedAt: new Date(input.now),
        },
      });

      await this.upsertNotificationInTx(tx, input.deliveryId, NotificationPurpose.DELIVERY_RECEIVED, input.notification, input.now);
      await tx.auditLog.create({
        data: {
          action: AuditAction.MANUAL_COMPLETE,
          actorUserId: input.actorUserId,
          deliveryId: updated.id,
          deviceId: updated.deviceId,
          details: { reason: input.reason, source: CompletionSource.MANUAL_ADMIN } as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return toDelivery(updated);
    });
  }

  private async upsertNotificationInTx(
    tx: Prisma.TransactionClient,
    deliveryId: string,
    purpose: NotificationPurpose,
    input: {
      recipient: string | null;
      recipientMasked: string;
      encryptedPayload: { ciphertext: string; iv: string; authTag: string };
    } | null,
    now: string,
  ): Promise<void> {
    if (!input) return;
    await tx.notification.upsert({
      where: { deliveryId_purpose: { deliveryId, purpose } },
      create: {
        deliveryId,
        purpose,
        status: 'PENDING',
        recipient: input.recipient,
        recipientMasked: input.recipientMasked,
        ciphertext: input.encryptedPayload.ciphertext,
        iv: input.encryptedPayload.iv,
        authTag: input.encryptedPayload.authTag,
        createdAt: new Date(now),
      },
      update: {},
    });
  }

  async listEventsByDelivery(deliveryId: string): Promise<DeviceEventRecord[]> {
    const rows = await this.client.deviceEvent.findMany({
      where: { deliveryId },
      orderBy: { receivedAt: 'asc' },
    });
    return rows.map(toEvent);
  }

  async getNotification(id: string): Promise<NotificationRecord | null> {
    const row = await this.client.notification.findUnique({ where: { id } });
    return row ? toNotification(row) : null;
  }

  async listNotificationsByDelivery(deliveryId: string): Promise<NotificationRecord[]> {
    const rows = await this.client.notification.findMany({
      where: { deliveryId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(toNotification);
  }

  async listNotifications(input: ListPageInput): Promise<NotificationRecord[]> {
    const rows = await this.client.notification.findMany({
      where: input.purpose ? { purpose: input.purpose } : {},
      orderBy: { createdAt: 'desc' },
      skip: (input.page - 1) * input.pageSize,
      take: input.pageSize,
    });
    return rows.map(toNotification);
  }

  async countNotifications(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number> {
    return this.client.notification.count({
      where: input.purpose ? { purpose: input.purpose } : {},
    });
  }

  async retryNotification(input: RetryNotificationInput): Promise<NotificationRecord | null> {
    const existing = await this.client.notification.findUnique({ where: { id: input.notificationId } });
    if (!existing || existing.retryCount >= input.maxRetries) return null;

    return this.client.$transaction(async (tx) => {
      const updated = await tx.notification.update({
        where: { id: input.notificationId, retryCount: existing.retryCount },
        data: {
          status: 'RETRY',
          retryCount: { increment: 1 },
          updatedAt: new Date(input.now),
        },
      });
      await tx.auditLog.create({
        data: {
          action: AuditAction.NOTIFICATION_RETRY,
          actorUserId: input.actorUserId,
          deliveryId: updated.deliveryId,
          details: { purpose: updated.purpose, retryCount: updated.retryCount } as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return toNotification(updated);
    });
  }

  async enqueueCommand(input: {
    command: MqttCommand;
    deviceId: string;
    deliveryId: string | null;
    requestId: string | null;
    expiresAt: string;
    now: string;
  }): Promise<CommandOutboxRecord> {
    return this.client.$transaction(async (tx) =>
      this.createCommandInTx(tx, {
        deviceId: input.deviceId,
        deliveryId: input.deliveryId,
        requestId: input.requestId,
        type: input.command.type,
        payload: input.command,
        expiresAt: input.expiresAt,
        now: input.now,
      }),
    );
  }

  async getActiveDeliveryIdForDevice(deviceId: string): Promise<string | null> {
    const delivery = await this.client.delivery.findFirst({
      where: { deviceId, status: { in: CONFLICTING_STATUSES } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return delivery?.id ?? null;
  }

  async enqueueCalibrationCommand(input: EnqueueCalibrationInput): Promise<CommandOutboxRecord> {
    return this.client.$transaction(async (tx) => {
      const device = await tx.device.findUnique({ where: { id: input.deviceId } });
      if (!device || !device.active) {
        throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
      }
      const busy = await tx.delivery.findFirst({
        where: { deviceId: device.id, status: { in: ACTIVE_DELIVERY_STATUSES as DbDeliveryStatus[] } },
      });
      if (busy) throw Errors.conflict('DEVICE_BUSY', 'Calibration requires an idle device');
      if (device.scaleState !== 'READY') {
        throw Errors.conflict('SCALE_NOT_READY', 'Calibration requires scaleState READY');
      }

      const command = await this.createCommandInTx(tx, {
        deviceId: device.id,
        deliveryId: null,
        requestId: input.requestId,
        type: 'maintenance.calibration',
        expiresAt: input.expiresAt,
        now: input.now,
        payload: {
          schemaVersion: SCHEMA_VERSION,
          messageId: input.messageId,
          deviceId: device.id,
          transactionId: null,
          sentAt: input.now,
          type: 'maintenance.calibration',
          commandId: input.commandId,
          expiresAt: input.expiresAt,
          data: {
            requestId: input.requestId,
            action: input.action === 'TARE' ? 'TARE' : 'SET_CALIBRATION_FACTOR',
            ...(input.calibrationFactor !== null ? { calibrationFactor: input.calibrationFactor } : {}),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          action: input.audit.action === 'CALIBRATION_TARE' ? AuditAction.CALIBRATION_TARE : AuditAction.CALIBRATION_FACTOR,
          actorUserId: input.actorUserId,
          deviceId: device.id,
          details: input.audit.details as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return command;
    });
  }

  async enqueueActuatorTestCommand(input: EnqueueActuatorTestInput): Promise<CommandOutboxRecord> {
    return this.client.$transaction(async (tx) => {
      const device = await tx.device.findUnique({ where: { id: input.deviceId } });
      if (!device || !device.active) {
        throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
      }
      if (device.connection !== 'online') {
        throw Errors.conflict('DEVICE_OFFLINE', 'Component testing requires an online device');
      }
      const busy = await tx.delivery.findFirst({
        where: { deviceId: device.id, status: { in: ACTIVE_DELIVERY_STATUSES as DbDeliveryStatus[] } },
      });
      if (busy) throw Errors.conflict('DEVICE_BUSY', 'Component testing requires an idle device');

      const command = await this.createCommandInTx(tx, {
        deviceId: device.id,
        deliveryId: null,
        requestId: input.requestId,
        type: 'maintenance.actuator-test',
        expiresAt: input.expiresAt,
        now: input.now,
        payload: {
          schemaVersion: SCHEMA_VERSION,
          messageId: input.messageId,
          deviceId: device.id,
          transactionId: null,
          sentAt: input.now,
          type: 'maintenance.actuator-test',
          commandId: input.commandId,
          expiresAt: input.expiresAt,
          data: {
            requestId: input.requestId,
            action: input.action,
            ...(input.reason ? { reason: input.reason } : {}),
          },
        },
      });

      await tx.auditLog.create({
        data: {
          action: AuditAction.ACTUATOR_TEST,
          actorUserId: input.actorUserId,
          deviceId: device.id,
          details: input.audit.details as Prisma.InputJsonValue,
          createdAt: new Date(input.now),
        },
      });
      return command;
    });
  }

  async listPendingCommands(limit: number, now: string): Promise<CommandOutboxRecord[]> {
    const rows = await this.client.commandOutbox.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        attempts: { lt: 5 },
        expiresAt: { gt: new Date(now) },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    if (rows.length === 0) return [];

    await this.client.commandOutbox.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { status: 'PROCESSING', attempts: { increment: 1 }, updatedAt: new Date(now) },
    });
    const refreshed = await this.client.commandOutbox.findMany({
      where: { id: { in: rows.map((row) => row.id) } },
      orderBy: { createdAt: 'asc' },
    });
    return refreshed.map(toCommand);
  }

  async countPendingCommands(now: string): Promise<number> {
    return this.client.commandOutbox.count({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        expiresAt: { gt: new Date(now) },
      },
    });
  }

  async expireStaleCommands(now: string): Promise<number> {
    const result = await this.client.commandOutbox.updateMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        expiresAt: { lte: new Date(now) },
      },
      data: { status: 'EXPIRED', updatedAt: new Date(now) },
    });
    return result.count;
  }

  async markCommandSent(commandId: string, at: string): Promise<void> {
    await this.client.commandOutbox.updateMany({
      where: { commandId },
      data: { status: 'SENT', publishedAt: new Date(at), updatedAt: new Date(at) },
    });
  }

  async markCommandFailed(commandId: string, error: string, at: string): Promise<void> {
    await this.client.$transaction([
      this.client.commandOutbox.updateMany({
        where: { commandId },
        data: { status: 'PENDING', lastError: redactedError(error), updatedAt: new Date(at) },
      }),
      this.client.systemMetric.upsert({
        where: { key: 'failedPublishCount' },
        create: { key: 'failedPublishCount', value: 1 },
        update: { value: { increment: 1 } },
      }),
    ]);
  }

  async markCommandExpired(commandId: string, error: string, at: string): Promise<void> {
    await this.client.$transaction([
      this.client.commandOutbox.updateMany({
        where: { commandId },
        data: { status: 'EXPIRED', lastError: redactedError(error), updatedAt: new Date(at) },
      }),
      this.client.systemMetric.upsert({
        where: { key: 'failedPublishCount' },
        create: { key: 'failedPublishCount', value: 1 },
        update: { value: { increment: 1 } },
      }),
    ]);
  }

  async incrementMetric(key: string, amount: number): Promise<void> {
    await this.client.systemMetric.upsert({
      where: { key },
      create: { key, value: amount },
      update: { value: { increment: amount } },
    });
  }

  async getMetric(key: string): Promise<number> {
    const row = await this.client.systemMetric.findUnique({ where: { key } });
    return row?.value ?? 0;
  }

  async countOnlineDevices(): Promise<number> {
    return this.client.device.count({ where: { connection: 'online' } });
  }

  async appendAudit(input: {
    action: AuditAction;
    actorUserId: string | null;
    deliveryId: string | null;
    deviceId: string | null;
    details: Record<string, unknown>;
    createdAt?: string;
  }): Promise<void> {
    await this.client.auditLog.create({
      data: {
        action: input.action,
        actorUserId: input.actorUserId,
        deliveryId: input.deliveryId,
        deviceId: input.deviceId,
        details: sanitizeLogContext(input.details) as Prisma.InputJsonValue,
        ...(input.createdAt ? { createdAt: new Date(input.createdAt) } : {}),
      },
    });
  }
}

function toDeliveryPrepared(delivery: DeliveryRecord): DeliveryRecord {
  return structuredClone(delivery);
}
