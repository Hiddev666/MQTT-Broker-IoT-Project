import {
  AccessRejectReason,
  ActuatorInferredDoorState,
  AuditAction,
  CompletionSource,
  DeliveryStatus,
  DeviceState,
  DoorState,
  NotificationPurpose,
  NotificationStatus,
  ScaleState,
  SCHEMA_VERSION,
  commandTopicSuffix,
  deviceTopic,
  sanitizeLogContext,
  type MqttCommand,
} from '@smartbox/contracts';
import { Errors } from '../errors.js';
import { safeEqualHex, uuid } from '../domain/crypto.js';
import { assertDeliveryTransition, isActiveDeliveryStatus } from '../domain/state.js';
import type {
  ApplyCalibrationResultInput,
  AuditLogRecord,
  BackendRepository,
  CancelDeliveryInput,
  CommandOutboxRecord,
  CommandStatus,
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

function clone<T>(value: T): T {
  return structuredClone(value);
}

function conflictsWithNewDelivery(status: DeliveryStatus): boolean {
  return isActiveDeliveryStatus(status) && status !== DeliveryStatus.OTP_ISSUED;
}

function nowIso(date = new Date()): string {
  return date.toISOString();
}

export class MemoryBackendRepository implements BackendRepository {
  private readonly users = new Map<string, UserRecord>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly devices = new Map<string, DeviceRecord>();
  private readonly deliveries = new Map<string, DeliveryRecord>();
  private readonly events = new Map<string, DeviceEventRecord>();
  private readonly notifications = new Map<string, NotificationRecord>();
  private readonly commands = new Map<string, CommandOutboxRecord>();
  private readonly audits: AuditLogRecord[] = [];
  private readonly metrics = new Map<string, number>();
  private mutex: Promise<void> = Promise.resolve();

  constructor(options?: { deviceCode?: string; calibrationFactor?: number }) {
    this.seedDevice(options?.deviceCode ?? 'spb-001', options?.calibrationFactor ?? 100.085);
  }

  seedOwner(email: string, passwordHash: string): UserRecord {
    const existing = [...this.users.values()].find((user) => user.email === email);
    if (existing) return clone(existing);

    const user: UserRecord = {
      id: uuid(),
      email,
      passwordHash,
      role: 'OWNER',
      createdAt: nowIso(),
    };
    this.users.set(user.id, user);
    return clone(user);
  }

  seedDevice(deviceCode: string, calibrationFactor = 100.085): void {
    const timestamp = nowIso();
    const device: DeviceRecord = {
      id: uuid(),
      deviceCode,
      active: true,
      connection: 'offline',
      deviceState: DeviceState.IDLE_LOCKED,
      doorState: DoorState.UNKNOWN,
      actuatorInferredDoorState: ActuatorInferredDoorState.UNKNOWN,
      lockActuatorState: 'UNKNOWN',
      scaleState: ScaleState.READY,
      lastWeightGrams: null,
      lastWeightAt: null,
      lockVerified: false,
      calibrationFactor,
      firmwareVersion: null,
      lastHealthAt: null,
      version: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.devices.set(device.id, device);
  }

  private async exclusive<T>(operation: () => T | Promise<T>): Promise<T> {
    const previous = this.mutex;
    let release!: () => void;
    this.mutex = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  async healthCheck(): Promise<boolean> {
    return true;
  }

  async findOwnerByEmail(email: string): Promise<UserRecord | null> {
    const user = [...this.users.values()].find((entry) => entry.email === email);
    return user ? clone(user) : null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const user = this.users.get(id);
    return user ? clone(user) : null;
  }

  async createSession(userId: string, tokenHash: string, expiresAt: string): Promise<void> {
    await this.exclusive(() => {
      const session: SessionRecord = {
        id: uuid(),
        tokenHash,
        userId,
        expiresAt,
        createdAt: nowIso(),
      };
      this.sessions.set(tokenHash, session);
    });
  }

  async getSession(tokenHash: string): Promise<SessionRecord | null> {
    const session = this.sessions.get(tokenHash);
    if (!session || Date.parse(session.expiresAt) <= Date.now()) return null;
    return clone(session);
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.exclusive(() => {
      this.sessions.delete(tokenHash);
    });
  }

  async findDeviceByCode(deviceCode: string): Promise<DeviceRecord | null> {
    const device = [...this.devices.values()].find((entry) => entry.deviceCode === deviceCode);
    return device ? clone(device) : null;
  }

  async findDeviceById(id: string): Promise<DeviceRecord | null> {
    const device = this.devices.get(id);
    return device ? clone(device) : null;
  }

  async listDevices(): Promise<DeviceRecord[]> {
    return clone([...this.devices.values()]);
  }

  async updateDeviceState(input: UpdateDeviceStateInput): Promise<void> {
    await this.exclusive(() => {
      const device = this.devices.get(input.deviceId);
      if (!device) return;
      if (input.version !== undefined && input.version !== device.version) return;

      if (input.connection !== undefined) device.connection = input.connection;
      if (input.deviceState !== undefined) device.deviceState = input.deviceState;
      if (input.scaleState !== undefined) device.scaleState = input.scaleState;
      if (input.lastWeightGrams !== undefined) device.lastWeightGrams = input.lastWeightGrams;
      if (input.lastWeightAt !== undefined) device.lastWeightAt = input.lastWeightAt;
      if (input.actuatorInferredDoorState !== undefined) {
        device.actuatorInferredDoorState = input.actuatorInferredDoorState;
      }
      if (input.lockActuatorState !== undefined) device.lockActuatorState = input.lockActuatorState;
      if (input.firmwareVersion !== undefined) device.firmwareVersion = input.firmwareVersion;
      device.lastHealthAt = input.receivedAt;
      device.version += 1;
      device.updatedAt = input.receivedAt;
    });
  }

  async applyCalibrationResult(input: ApplyCalibrationResultInput): Promise<void> {
    await this.exclusive(() => {
      const device = this.devices.get(input.deviceId);
      if (!device) return;
      if (input.version !== undefined && input.version !== device.version) return;

      device.scaleState = input.scaleState;
      if (input.status === 'SUCCESS' && input.calibrationFactor !== null) {
        device.calibrationFactor = input.calibrationFactor;
      }
      device.lastHealthAt = input.receivedAt;
      device.version += 1;
      device.updatedAt = input.receivedAt;
    });
  }

  async getDelivery(id: string): Promise<DeliveryRecord | null> {
    const delivery = this.deliveries.get(id);
    return delivery ? clone(delivery) : null;
  }

  async listDeliveries(input: ListPageInput): Promise<DeliveryRecord[]> {
    const offset = (input.page - 1) * input.pageSize;
    const filtered = [...this.deliveries.values()]
      .filter((delivery) => !input.status || delivery.status === input.status)
      .filter((delivery) => !input.deviceId || delivery.deviceId === input.deviceId)
      .filter((delivery) => !input.from || delivery.createdAt >= input.from)
      .filter((delivery) => !input.to || delivery.createdAt <= input.to)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(offset, offset + input.pageSize);
    return clone(filtered);
  }

  async countDeliveries(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number> {
    return [...this.deliveries.values()]
      .filter((delivery) => !input.status || delivery.status === input.status)
      .filter((delivery) => !input.deviceId || delivery.deviceId === input.deviceId)
      .filter((delivery) => !input.from || delivery.createdAt >= input.from)
      .filter((delivery) => !input.to || delivery.createdAt <= input.to).length;
  }

  async countActiveDeliveries(deviceId?: string): Promise<number> {
    return [...this.deliveries.values()]
      .filter((delivery) => !deviceId || delivery.deviceId === deviceId)
      .filter((delivery) => conflictsWithNewDelivery(delivery.status)).length;
  }

  async countDeliveriesByStatus(status: DeliveryStatus, since?: string): Promise<number> {
    return [...this.deliveries.values()]
      .filter((delivery) => delivery.status === status)
      .filter((delivery) => !since || delivery.createdAt >= since).length;
  }

  async createDelivery(input: CreateDeliveryInput): Promise<DeliveryRecord> {
    return this.exclusive(() => {
      const device = this.devices.get(input.deviceId);
      if (!device || !device.active) {
        throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
      }
      if ([...this.deliveries.values()].some((delivery) => device.id === delivery.deviceId && conflictsWithNewDelivery(delivery.status))) {
        throw Errors.conflict('DEVICE_BUSY', 'Device has another active transaction');
      }

      for (const delivery of this.deliveries.values()) {
        if (delivery.deviceId === device.id && delivery.status === DeliveryStatus.OTP_ISSUED) {
          delivery.status = DeliveryStatus.CANCELLED;
          delivery.updatedAt = nowIso();
          delivery.version += 1;
        }
      }

      const timestamp = nowIso();
      const delivery: DeliveryRecord = {
        id: input.id,
        deviceId: device.id,
        status: DeliveryStatus.OTP_ISSUED,
        doorState: DoorState.UNKNOWN,
        actuatorInferredDoorState: ActuatorInferredDoorState.UNKNOWN,
        actuatorInferredDoorStateAtCompletion: null,
        scaleState: device.scaleState,
        lockVerified: false,
        completionSource: null,
        courierWhatsappNumber: input.courierWhatsappNumber,
        otpHash: input.otpHash,
        otpAttemptCount: 0,
        otpExpiresAt: input.otpExpiresAt,
        otpUsedAt: null,
        otpLockedUntil: null,
        accessGrantedAt: null,
        weightGrams: null,
        finalWeightGrams: null,
        version: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      this.deliveries.set(delivery.id, delivery);

      if (input.notification) {
        const notification: NotificationRecord = {
          id: uuid(),
          deliveryId: delivery.id,
          purpose: NotificationPurpose.OTP_COURIER,
          status: NotificationStatus.PENDING,
          recipient: input.courierWhatsappNumber,
          recipientMasked: input.notification.recipientMasked,
          ciphertext: input.notification.encryptedPayload.ciphertext,
          iv: input.notification.encryptedPayload.iv,
          authTag: input.notification.encryptedPayload.authTag,
          payloadExpiresAt: input.notification.expiresAt,
          retryCount: 0,
          lastError: null,
          sentAt: null,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        this.notifications.set(notification.id, notification);
      }

      this.appendAuditSync({
        action: AuditAction.OTP_CREATED,
        actorUserId: input.audit.actorUserId,
        deliveryId: delivery.id,
        deviceId: device.id,
        details: input.audit.details,
        createdAt: timestamp,
      });

      return clone(delivery);
    });
  }

  private createCommand(input: {
    deviceId: string;
    deliveryId: string | null;
    requestId: string | null;
    type: CommandOutboxRecord['type'];
    payload: MqttCommand;
    expiresAt: string;
    now: string;
  }): CommandOutboxRecord {
    const device = this.devices.get(input.deviceId);
    const mqttDeviceId = device?.deviceCode ?? input.deviceId;
    const payload = { ...input.payload, deviceId: mqttDeviceId } as MqttCommand;
    const command: CommandOutboxRecord = {
      id: uuid(),
      commandId: input.payload.commandId,
      deviceId: input.deviceId,
      deliveryId: input.deliveryId,
      requestId: input.requestId,
      type: input.type,
      topic: deviceTopic(mqttDeviceId, commandTopicSuffix[input.type]),
      qos: 1,
      retained: false,
      payload: clone(payload),
      status: 'PENDING',
      attempts: 0,
      expiresAt: input.expiresAt,
      publishedAt: null,
      lastError: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.commands.set(command.id, command);
    return clone(command);
  }

  async verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult> {
    return this.exclusive(() => {
      let delivery: DeliveryRecord | undefined;
      if (input.transactionId) {
        delivery = this.deliveries.get(input.transactionId);
      } else {
        // Pre-grant flow: resolve the single active delivery for the device.
        const matches = [...this.deliveries.values()]
          .filter((item) => item.deviceId === input.deviceId && isActiveDeliveryStatus(item.status))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        if (matches.length > 1) {
          return { ok: false, reason: AccessRejectReason.TRANSACTION_MISMATCH, remainingAttempts: 0, delivery: null, command: null };
        }
        delivery = matches[0];
      }
      if (!delivery) {
        return this.rejectOtp(input, AccessRejectReason.NO_ACTIVE_TRANSACTION, 0, null);
      }

      const device = this.devices.get(delivery.deviceId);
      if (!device || !device.active) {
        return this.rejectOtp(input, AccessRejectReason.DEVICE_NOT_READY, delivery.otpAttemptCount, delivery);
      }
      if (input.deviceId !== delivery.deviceId) {
        return this.rejectOtp(input, AccessRejectReason.TRANSACTION_MISMATCH, delivery.otpAttemptCount, delivery);
      }
      if (delivery.status === DeliveryStatus.OTP_ISSUED && Date.parse(delivery.otpExpiresAt) <= Date.parse(input.now)) {
        delivery.status = DeliveryStatus.EXPIRED;
        delivery.updatedAt = input.now;
        delivery.version += 1;
        return this.rejectOtp(input, AccessRejectReason.EXPIRED_OTP, delivery.otpAttemptCount, delivery);
      }
      if (delivery.status !== DeliveryStatus.OTP_ISSUED) {
        const reason =
          delivery.status === DeliveryStatus.LOCKED_OUT
            ? AccessRejectReason.OTP_LOCKED_OUT
            : delivery.otpUsedAt
              ? AccessRejectReason.OTP_ALREADY_USED
              : AccessRejectReason.NO_ACTIVE_TRANSACTION;
        return this.rejectOtp(input, reason, delivery.otpAttemptCount, delivery);
      }
      if (delivery.otpLockedUntil && Date.parse(delivery.otpLockedUntil) > Date.parse(input.now)) {
        return this.rejectOtp(input, AccessRejectReason.OTP_LOCKED_OUT, delivery.otpAttemptCount, delivery);
      }
      if (delivery.otpAttemptCount >= input.policy.maxAttempts) {
        delivery.otpLockedUntil = new Date(Date.parse(input.now) + input.policy.lockoutSeconds * 1000).toISOString();
        delivery.status = DeliveryStatus.LOCKED_OUT;
        delivery.updatedAt = input.now;
        delivery.version += 1;
        return this.rejectOtp(input, AccessRejectReason.OTP_LOCKED_OUT, delivery.otpAttemptCount, delivery);
      }

      const candidateHash = input.verifyCandidate(delivery.id);
      if (!safeEqualHex(delivery.otpHash, candidateHash)) {
        delivery.otpAttemptCount += 1;
        delivery.version += 1;
        delivery.updatedAt = input.now;
        let reason: AccessRejectReason = AccessRejectReason.INVALID_OTP;
        if (delivery.otpAttemptCount >= input.policy.maxAttempts) {
          delivery.otpLockedUntil = new Date(Date.parse(input.now) + input.policy.lockoutSeconds * 1000).toISOString();
          delivery.status = DeliveryStatus.LOCKED_OUT;
          reason = AccessRejectReason.OTP_LOCKED_OUT;
        }
        const remaining = Math.max(0, input.policy.maxAttempts - delivery.otpAttemptCount);
        return this.rejectOtp(input, reason, remaining, delivery);
      }

      assertDeliveryTransition(delivery.status, DeliveryStatus.ACCESS_GRANTED);
      delivery.status = DeliveryStatus.ACCESS_GRANTED;
      delivery.otpUsedAt = input.now;
      delivery.accessGrantedAt = input.now;
      delivery.version += 1;
      delivery.updatedAt = input.now;

      const command = this.createCommand({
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

      this.appendAuditSync({
        action: AuditAction.OTP_VERIFIED,
        actorUserId: input.audit.actorUserId,
        deliveryId: delivery.id,
        deviceId: delivery.deviceId,
        details: input.audit.details,
        createdAt: input.now,
      });

      return { ok: true, delivery: clone(delivery), command };
    });
  }

  private rejectOtp(
    input: VerifyOtpInput,
    reason: (typeof AccessRejectReason)[keyof typeof AccessRejectReason],
    remainingAttempts: number,
    delivery: DeliveryRecord | null,
  ): VerifyOtpResult {
    if (!delivery) {
      return { ok: false, reason, remainingAttempts, delivery: null, command: null };
    }

    const command = this.createCommand({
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
        commandId: input.command.commandId,
        expiresAt: input.command.expiresAt,
        data: { reason, remainingAttempts },
      },
    });

    return { ok: false, reason, remainingAttempts, delivery: clone(delivery), command };
  }

  async cancelDelivery(input: CancelDeliveryInput): Promise<DeliveryRecord | null> {
    return this.exclusive(() => {
      const delivery = this.deliveries.get(input.deliveryId);
      if (!delivery || delivery.status !== DeliveryStatus.OTP_ISSUED) return null;

      delivery.status = DeliveryStatus.CANCELLED;
      delivery.version += 1;
      delivery.updatedAt = input.now;
      this.appendAuditSync({
        action: AuditAction.DELIVERY_CANCELLED,
        actorUserId: input.actorUserId,
        deliveryId: delivery.id,
        deviceId: delivery.deviceId,
        details: input.details,
        createdAt: input.now,
      });
      return clone(delivery);
    });
  }

  async recordEvent(input: RecordEventInput): Promise<RecordEventResult> {
    return this.exclusive(() => {
      const duplicateMessage = [...this.events.values()].find((event) => event.messageId === input.messageId);
      if (duplicateMessage) return { duplicate: true, event: clone(duplicateMessage) };
      if (input.requestId) {
        const duplicateRequest = [...this.events.values()].find(
          (event) => event.requestId === input.requestId && event.type === input.type,
        );
        if (duplicateRequest) return { duplicate: true, event: clone(duplicateRequest) };
      }

      const event: DeviceEventRecord = {
        id: uuid(),
        messageId: input.messageId,
        deviceId: input.deviceId,
        deliveryId: input.deliveryId,
        topic: input.topic,
        type: input.type,
        requestId: input.requestId,
        schemaVersion: input.schemaVersion,
        receivedAt: input.receivedAt,
        payloadSanitized: sanitizeLogContext(input.payloadSanitized),
      };
      this.events.set(event.id, event);
      return { duplicate: false, event: clone(event) };
    });
  }

  async markFinishFlow(input: {
    deliveryId: string;
    requestId: string;
    finalWeightGrams: number;
    actuatorInferredDoorState: ActuatorInferredDoorState;
    now: string;
  }): Promise<DeliveryRecord | null> {
    return this.exclusive(() => {
      const delivery = this.deliveries.get(input.deliveryId);
      if (!delivery) return null;
      if (delivery.status === DeliveryStatus.COMPLETED) return clone(delivery);
      if (delivery.status === DeliveryStatus.WAITING_DOOR_CLOSE || delivery.status === DeliveryStatus.LOCKING) {
        return clone(delivery);
      }
      if (delivery.status === DeliveryStatus.ACCESS_GRANTED) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.DOOR_OPEN);
        delivery.status = DeliveryStatus.DOOR_OPEN;
        delivery.version += 1;
      }
      if (delivery.status === DeliveryStatus.DOOR_OPEN) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.FINISH_REQUESTED);
        delivery.status = DeliveryStatus.FINISH_REQUESTED;
        delivery.version += 1;
      }
      if (delivery.status === DeliveryStatus.FINISH_REQUESTED) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.WAITING_DOOR_CLOSE);
        delivery.status = DeliveryStatus.WAITING_DOOR_CLOSE;
        delivery.version += 1;
      }
      delivery.weightGrams = input.finalWeightGrams;
      delivery.finalWeightGrams = input.finalWeightGrams;
      delivery.actuatorInferredDoorState = input.actuatorInferredDoorState;
      delivery.doorState = DoorState.UNKNOWN;
      delivery.lockVerified = false;
      delivery.updatedAt = input.now;
      return clone(delivery);
    });
  }

  async completeDelivery(input: CompleteDeliveryInput): Promise<DeliveryRecord | null> {
    return this.exclusive(() => {
      const delivery = this.deliveries.get(input.deliveryId);
      if (!delivery) return null;
      if (delivery.status === DeliveryStatus.COMPLETED) return clone(delivery);
      if (input.source === CompletionSource.SOLENOID_INFERRED && !input.q15RiskAccepted) return null;
      if (input.source === CompletionSource.DEVICE_EVENT) return null;
      if (delivery.status === DeliveryStatus.ACCESS_GRANTED) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.DOOR_OPEN);
        delivery.status = DeliveryStatus.DOOR_OPEN;
        delivery.version += 1;
      }
      if (delivery.status === DeliveryStatus.DOOR_OPEN) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.FINISH_REQUESTED);
        delivery.status = DeliveryStatus.FINISH_REQUESTED;
        delivery.version += 1;
      }
      if (delivery.status === DeliveryStatus.FINISH_REQUESTED) {
        assertDeliveryTransition(delivery.status, DeliveryStatus.WAITING_DOOR_CLOSE);
        delivery.status = DeliveryStatus.WAITING_DOOR_CLOSE;
        delivery.version += 1;
      }
      assertDeliveryTransition(delivery.status, DeliveryStatus.COMPLETED);

      delivery.status = DeliveryStatus.COMPLETED;
      delivery.completionSource = input.source;
      delivery.actuatorInferredDoorStateAtCompletion = input.actuatorInferredDoorState;
      delivery.doorState = DoorState.UNKNOWN;
      delivery.actuatorInferredDoorState = input.actuatorInferredDoorState;
      delivery.lockVerified = false;
      delivery.finalWeightGrams = input.finalWeightGrams;
      delivery.weightGrams = input.finalWeightGrams;
      delivery.version += 1;
      delivery.updatedAt = input.now;

      this.upsertNotification(delivery.id, NotificationPurpose.DELIVERY_RECEIVED, input.notification, input.now);
      this.appendAuditSync({
        action: AuditAction.MANUAL_COMPLETE,
        actorUserId: input.audit.actorUserId,
        deliveryId: delivery.id,
        deviceId: delivery.deviceId,
        details: input.audit.details,
        createdAt: input.now,
      });
      return clone(delivery);
    });
  }

  async manualCompleteDelivery(input: ManualCompleteInput): Promise<DeliveryRecord | null> {
    return this.exclusive(() => {
      const delivery = this.deliveries.get(input.deliveryId);
      if (!delivery) return null;
      if (delivery.status === DeliveryStatus.COMPLETED) return clone(delivery);
      assertDeliveryTransition(delivery.status, DeliveryStatus.COMPLETED);

      delivery.status = DeliveryStatus.COMPLETED;
      delivery.completionSource = CompletionSource.MANUAL_ADMIN;
      delivery.actuatorInferredDoorStateAtCompletion = ActuatorInferredDoorState.UNKNOWN;
      delivery.actuatorInferredDoorState = ActuatorInferredDoorState.UNKNOWN;
      delivery.doorState = DoorState.UNKNOWN;
      delivery.lockVerified = false;
      delivery.version += 1;
      delivery.updatedAt = input.now;

      this.upsertNotification(delivery.id, NotificationPurpose.DELIVERY_RECEIVED, input.notification, input.now);
      this.appendAuditSync({
        action: AuditAction.MANUAL_COMPLETE,
        actorUserId: input.actorUserId,
        deliveryId: delivery.id,
        deviceId: delivery.deviceId,
        details: { reason: input.reason, source: CompletionSource.MANUAL_ADMIN },
        createdAt: input.now,
      });
      return clone(delivery);
    });
  }

  private upsertNotification(
    deliveryId: string,
    purpose: NotificationPurpose,
    input: {
      recipient: string | null;
      recipientMasked: string;
      encryptedPayload: { ciphertext: string; iv: string; authTag: string };
    } | null,
    now: string,
  ): void {
    if (!input) return;
    const existing = [...this.notifications.values()].find(
      (notification) => notification.deliveryId === deliveryId && notification.purpose === purpose,
    );
    if (existing) return;

    const notification: NotificationRecord = {
      id: uuid(),
      deliveryId,
      purpose,
      status: NotificationStatus.PENDING,
      recipient: input.recipient,
      recipientMasked: input.recipientMasked,
      ciphertext: input.encryptedPayload.ciphertext,
      iv: input.encryptedPayload.iv,
      authTag: input.encryptedPayload.authTag,
      payloadExpiresAt: null,
      retryCount: 0,
      lastError: null,
      sentAt: null,
      createdAt: now,
      updatedAt: now,
    };
    this.notifications.set(notification.id, notification);
  }

  async listEventsByDelivery(deliveryId: string): Promise<DeviceEventRecord[]> {
    return clone(
      [...this.events.values()]
        .filter((event) => event.deliveryId === deliveryId)
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)),
    );
  }

  async getNotification(id: string): Promise<NotificationRecord | null> {
    const notification = this.notifications.get(id);
    return notification ? clone(notification) : null;
  }

  async listNotificationsByDelivery(deliveryId: string): Promise<NotificationRecord[]> {
    return clone(
      [...this.notifications.values()]
        .filter((notification) => notification.deliveryId === deliveryId)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    );
  }

  async listNotifications(input: ListPageInput): Promise<NotificationRecord[]> {
    const offset = (input.page - 1) * input.pageSize;
    return clone(
      [...this.notifications.values()]
        .filter((notification) => !input.purpose || notification.purpose === input.purpose)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(offset, offset + input.pageSize),
    );
  }

  async countNotifications(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number> {
    return [...this.notifications.values()].filter((notification) => !input.purpose || notification.purpose === input.purpose).length;
  }

  async retryNotification(input: RetryNotificationInput): Promise<NotificationRecord | null> {
    return this.exclusive(() => {
      const notification = this.notifications.get(input.notificationId);
      if (!notification || notification.retryCount >= input.maxRetries) return null;

      notification.status = NotificationStatus.RETRY;
      notification.retryCount += 1;
      notification.updatedAt = input.now;
      this.appendAuditSync({
        action: AuditAction.NOTIFICATION_RETRY,
        actorUserId: input.actorUserId,
        deliveryId: notification.deliveryId,
        deviceId: null,
        details: { purpose: notification.purpose, retryCount: notification.retryCount },
        createdAt: input.now,
      });
      return clone(notification);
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
    return this.exclusive(() =>
      this.createCommand({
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
    const device = this.devices.get(deviceId);
    if (!device) return null;
    const active = [...this.deliveries.values()]
      .filter((delivery) => delivery.deviceId === device.id && isActiveDeliveryStatus(delivery.status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return active?.id ?? null;
  }

  async enqueueCalibrationCommand(input: EnqueueCalibrationInput): Promise<CommandOutboxRecord> {
    return this.exclusive(() => {
      const device = this.devices.get(input.deviceId);
      if (!device || !device.active) {
        throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
      }
      if (
        [...this.deliveries.values()].some(
          (delivery) => delivery.deviceId === device.id && isActiveDeliveryStatus(delivery.status),
        )
      ) {
        throw Errors.conflict('DEVICE_BUSY', 'Calibration requires an idle device');
      }
      if (device.scaleState !== ScaleState.READY) {
        throw Errors.conflict('SCALE_NOT_READY', 'Calibration requires scaleState READY');
      }

      const command = this.createCommand({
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

      this.appendAuditSync({
        action: input.audit.action,
        actorUserId: input.actorUserId,
        deliveryId: null,
        deviceId: device.id,
        details: input.audit.details,
        createdAt: input.now,
      });
      return command;
    });
  }

  async enqueueActuatorTestCommand(input: EnqueueActuatorTestInput): Promise<CommandOutboxRecord> {
    return this.exclusive(() => {
      const device = this.devices.get(input.deviceId);
      if (!device || !device.active) {
        throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
      }
      if (device.connection !== 'online') {
        throw Errors.conflict('DEVICE_OFFLINE', 'Component testing requires an online device');
      }
      if (
        [...this.deliveries.values()].some(
          (delivery) => delivery.deviceId === device.id && isActiveDeliveryStatus(delivery.status),
        )
      ) {
        throw Errors.conflict('DEVICE_BUSY', 'Component testing requires an idle device');
      }

      const command = this.createCommand({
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

      this.appendAuditSync({
        action: input.audit.action,
        actorUserId: input.actorUserId,
        deliveryId: null,
        deviceId: device.id,
        details: input.audit.details,
        createdAt: input.now,
      });
      return command;
    });
  }

  async listPendingCommands(limit: number, now: string): Promise<CommandOutboxRecord[]> {
    return this.exclusive(() => {
      const pending = [...this.commands.values()]
        .filter((command) => command.status === 'PENDING' || command.status === 'PROCESSING')
        .filter((command) => command.attempts < 5)
        .filter((command) => Date.parse(command.expiresAt) > Date.parse(now))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        .slice(0, limit);

      for (const command of pending) {
        command.status = 'PROCESSING';
        command.attempts += 1;
        command.updatedAt = now;
      }
      return clone(pending);
    });
  }

  async countPendingCommands(now: string): Promise<number> {
    return [...this.commands.values()]
      .filter((command) => command.status === 'PENDING' || command.status === 'PROCESSING')
      .filter((command) => Date.parse(command.expiresAt) > Date.parse(now)).length;
  }

  async expireStaleCommands(now: string): Promise<number> {
    return this.exclusive(() => {
      let expired = 0;
      for (const command of this.commands.values()) {
        if (
          (command.status === 'PENDING' || command.status === 'PROCESSING') &&
          Date.parse(command.expiresAt) <= Date.parse(now)
        ) {
          command.status = 'EXPIRED';
          command.updatedAt = now;
          expired += 1;
        }
      }
      return expired;
    });
  }

  async markCommandSent(commandId: string, at: string): Promise<void> {
    await this.exclusive(() => {
      const command = [...this.commands.values()].find((entry) => entry.commandId === commandId);
      if (!command) return;
      command.status = 'SENT';
      command.publishedAt = at;
      command.updatedAt = at;
    });
  }

  async markCommandFailed(commandId: string, error: string, at: string): Promise<void> {
    await this.exclusive(() => {
      const command = [...this.commands.values()].find((entry) => entry.commandId === commandId);
      if (!command) return;
      command.status = 'PENDING';
      const redacted = sanitizeLogContext({ error }).error;
      command.lastError = typeof redacted === 'string' ? redacted : null;
      command.updatedAt = at;
      this.metrics.set('failedPublishCount', (this.metrics.get('failedPublishCount') ?? 0) + 1);
    });
  }

  async markCommandExpired(commandId: string, error: string, at: string): Promise<void> {
    await this.exclusive(() => {
      const command = [...this.commands.values()].find((entry) => entry.commandId === commandId);
      if (!command) return;
      command.status = 'EXPIRED';
      const redacted = sanitizeLogContext({ error }).error;
      command.lastError = typeof redacted === 'string' ? redacted : null;
      command.updatedAt = at;
      this.metrics.set('failedPublishCount', (this.metrics.get('failedPublishCount') ?? 0) + 1);
    });
  }

  async incrementMetric(key: string, amount: number): Promise<void> {
    await this.exclusive(() => {
      this.metrics.set(key, (this.metrics.get(key) ?? 0) + amount);
    });
  }

  async getMetric(key: string): Promise<number> {
    return this.metrics.get(key) ?? 0;
  }

  async countOnlineDevices(): Promise<number> {
    return [...this.devices.values()].filter((device) => device.connection === 'online').length;
  }

  async appendAudit(input: {
    action: AuditAction;
    actorUserId: string | null;
    deliveryId: string | null;
    deviceId: string | null;
    details: Record<string, unknown>;
    createdAt?: string;
  }): Promise<void> {
    await this.exclusive(() => this.appendAuditSync(input));
  }

  private appendAuditSync(input: {
    action: AuditAction;
    actorUserId: string | null;
    deliveryId: string | null;
    deviceId: string | null;
    details: Record<string, unknown>;
    createdAt?: string;
  }): void {
    const record: AuditLogRecord = {
      id: uuid(),
      action: input.action,
      actorUserId: input.actorUserId,
      deliveryId: input.deliveryId,
      deviceId: input.deviceId,
      details: sanitizeLogContext(input.details),
      createdAt: input.createdAt ?? nowIso(),
    };
    this.audits.push(record);
  }

  listAuditLogs(): AuditLogRecord[] {
    return clone(this.audits);
  }

  listCommandOutbox(): CommandOutboxRecord[] {
    return clone([...this.commands.values()]);
  }

  listEventsRaw(): DeviceEventRecord[] {
    return clone([...this.events.values()]);
  }

  listNotificationsRaw(): NotificationRecord[] {
    return clone([...this.notifications.values()]);
  }

  resetMetrics(): void {
    this.metrics.clear();
  }

  setDeviceState(deviceId: string, patch: Partial<DeviceRecord>): void {
    const device = this.devices.get(deviceId);
    if (device) Object.assign(device, patch);
  }
}

export type { CommandStatus };
