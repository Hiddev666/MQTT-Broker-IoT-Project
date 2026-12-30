import type {
  AccessRejectReason,
  ActuatorCommandState,
  ActuatorInferredDoorState,
  AuditAction,
  BaileysStatus,
  CommandAction,
  CompletionSource,
  DeliveryStatus,
  DeviceState,
  DoorState,
  MqttCommand,
  NotificationPurpose,
  NotificationStatus,
  ScaleState,
} from '@smartbox/contracts';

export type IsoTimestamp = string;

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  role: 'OWNER';
  createdAt: IsoTimestamp;
}

export interface SessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  expiresAt: IsoTimestamp;
  createdAt: IsoTimestamp;
}

export interface DeviceRecord {
  id: string;
  deviceCode: string;
  active: boolean;
  connection: 'online' | 'offline';
  deviceState: DeviceState;
  doorState: DoorState;
  actuatorInferredDoorState: ActuatorInferredDoorState;
  lockActuatorState: ActuatorCommandState;
  scaleState: ScaleState;
  lastWeightGrams: number | null;
  lastWeightAt: IsoTimestamp | null;
  lockVerified: boolean;
  calibrationFactor: number;
  firmwareVersion: string | null;
  lastHealthAt: IsoTimestamp | null;
  version: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface DeliveryRecord {
  id: string;
  deviceId: string;
  status: DeliveryStatus;
  doorState: DoorState;
  actuatorInferredDoorState: ActuatorInferredDoorState;
  actuatorInferredDoorStateAtCompletion: ActuatorInferredDoorState | null;
  scaleState: ScaleState;
  lockVerified: boolean;
  completionSource: CompletionSource | null;
  courierWhatsappNumber: string | null;
  otpHash: string;
  otpAttemptCount: number;
  otpExpiresAt: IsoTimestamp;
  otpUsedAt: IsoTimestamp | null;
  otpLockedUntil: IsoTimestamp | null;
  accessGrantedAt: IsoTimestamp | null;
  weightGrams: number | null;
  finalWeightGrams: number | null;
  version: number;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface DeviceEventRecord {
  id: string;
  messageId: string;
  deviceId: string;
  deliveryId: string | null;
  topic: string;
  type: string;
  requestId: string | null;
  schemaVersion: number;
  receivedAt: IsoTimestamp;
  payloadSanitized: Record<string, unknown>;
}

export interface NotificationRecord {
  id: string;
  deliveryId: string;
  purpose: NotificationPurpose;
  status: NotificationStatus;
  recipient: string | null;
  recipientMasked: string;
  ciphertext: string | null;
  iv: string | null;
  authTag: string | null;
  payloadExpiresAt: IsoTimestamp | null;
  retryCount: number;
  lastError: string | null;
  sentAt: IsoTimestamp | null;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export type CommandType = MqttCommand['type'];
export type CommandStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'EXPIRED';

export interface CommandOutboxRecord {
  id: string;
  commandId: string;
  deviceId: string;
  deliveryId: string | null;
  requestId: string | null;
  type: CommandType;
  topic: string;
  qos: 0 | 1;
  retained: false;
  payload: MqttCommand;
  status: CommandStatus;
  attempts: number;
  expiresAt: IsoTimestamp;
  publishedAt: IsoTimestamp | null;
  lastError: string | null;
  createdAt: IsoTimestamp;
  updatedAt: IsoTimestamp;
}

export interface AuditLogRecord {
  id: string;
  action: AuditAction;
  actorUserId: string | null;
  deliveryId: string | null;
  deviceId: string | null;
  details: Record<string, unknown>;
  createdAt: IsoTimestamp;
}

export interface EncryptedNotificationPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface CreateDeliveryInput {
  id: string;
  deviceId: string;
  otpHash: string;
  otpExpiresAt: IsoTimestamp;
  courierWhatsappNumber: string | null;
  notification: {
    recipientMasked: string;
    encryptedPayload: EncryptedNotificationPayload;
    expiresAt: IsoTimestamp;
  } | null;
  audit: {
    actorUserId: string | null;
    details: Record<string, unknown>;
  };
}

export interface OtpPolicy {
  maxAttempts: number;
  lockoutSeconds: number;
  unlockWindowSeconds: number;
}

export interface VerifyOtpInput {
  deviceId: string;
  /** Delivery/transaction UUID; null means "resolve active delivery for device" (pre-grant OTP flow). */
  transactionId: string | null;
  now: IsoTimestamp;
  policy: OtpPolicy;
  /** Computes a candidate OTP hash for a concrete delivery id (hash is bound to delivery id). */
  verifyCandidate: (deliveryId: string) => string;
  command: {
    commandId: string;
    messageId: string;
    sentAt: IsoTimestamp;
    expiresAt: IsoTimestamp;
    graceSeconds: number;
  };
  audit: {
    actorUserId: string | null;
    details: Record<string, unknown>;
  };
}

export type VerifyOtpResult =
  | {
      ok: true;
      delivery: DeliveryRecord;
      command: CommandOutboxRecord;
    }
  | {
      ok: false;
      reason: AccessRejectReason;
      remainingAttempts: number;
      delivery: DeliveryRecord | null;
      command: CommandOutboxRecord | null;
    };

export interface CancelDeliveryInput {
  deliveryId: string;
  now: IsoTimestamp;
  actorUserId: string;
  details: Record<string, unknown>;
}

export interface RecordEventInput {
  messageId: string;
  deviceId: string;
  deliveryId: string | null;
  requestId: string | null;
  type: string;
  topic: string;
  schemaVersion: number;
  receivedAt: IsoTimestamp;
  payloadSanitized: Record<string, unknown>;
}

export interface RecordEventResult {
  duplicate: boolean;
  event: DeviceEventRecord;
}

export interface CompleteDeliveryInput {
  deliveryId: string;
  requestId: string | null;
  source: CompletionSource;
  finalWeightGrams: number;
  actuatorInferredDoorState: ActuatorInferredDoorState;
  now: IsoTimestamp;
  q15RiskAccepted: boolean;
  notification: {
    recipient: string | null;
    recipientMasked: string;
    encryptedPayload: EncryptedNotificationPayload;
  } | null;
  audit: {
    actorUserId: string | null;
    details: Record<string, unknown>;
  };
}

export interface ManualCompleteInput {
  deliveryId: string;
  now: IsoTimestamp;
  reason: string | null;
  actorUserId: string;
  notification: {
    recipient: string | null;
    recipientMasked: string;
    encryptedPayload: EncryptedNotificationPayload;
  } | null;
}

export interface EnqueueCalibrationInput {
  deviceId: string;
  requestId: string;
  commandId: string;
  messageId: string;
  action: CommandAction;
  calibrationFactor: number | null;
  expiresAt: IsoTimestamp;
  now: IsoTimestamp;
  actorUserId: string;
  audit: {
    action: 'CALIBRATION_TARE' | 'CALIBRATION_FACTOR';
    details: Record<string, unknown>;
  };
}

export interface EnqueueActuatorTestInput {
  deviceId: string;
  requestId: string;
  commandId: string;
  messageId: string;
  action: 'LOCK' | 'UNLOCK';
  reason: string | null;
  expiresAt: IsoTimestamp;
  now: IsoTimestamp;
  actorUserId: string;
  audit: {
    action: 'ACTUATOR_TEST';
    details: Record<string, unknown>;
  };
}

export interface UpdateDeviceStateInput {
  deviceId: string;
  receivedAt: IsoTimestamp;
  connection?: 'online' | 'offline';
  deviceState?: DeviceState;
  scaleState?: ScaleState;
  lastWeightGrams?: number | null;
  lastWeightAt?: IsoTimestamp | null;
  actuatorInferredDoorState?: ActuatorInferredDoorState;
  lockActuatorState?: ActuatorCommandState;
  firmwareVersion?: string | null;
  version?: number;
}

export interface ApplyCalibrationResultInput {
  deviceId: string;
  requestId: string;
  status: 'SUCCESS' | 'FAILED';
  scaleState: ScaleState;
  calibrationFactor: number | null;
  receivedAt: IsoTimestamp;
  version?: number;
}

export interface RetryNotificationInput {
  notificationId: string;
  now: IsoTimestamp;
  actorUserId: string;
  maxRetries: number;
}

export interface ListPageInput {
  page: number;
  pageSize: number;
  status?: DeliveryStatus;
  deviceId?: string;
  purpose?: NotificationPurpose;
  from?: IsoTimestamp;
  to?: IsoTimestamp;
}

export interface BackendRepository {
  healthCheck(): Promise<boolean>;
  findOwnerByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createSession(userId: string, tokenHash: string, expiresAt: IsoTimestamp): Promise<void>;
  getSession(tokenHash: string): Promise<SessionRecord | null>;
  deleteSession(tokenHash: string): Promise<void>;

  findDeviceByCode(deviceCode: string): Promise<DeviceRecord | null>;
  findDeviceById(id: string): Promise<DeviceRecord | null>;
  listDevices(): Promise<DeviceRecord[]>;
  updateDeviceState(input: UpdateDeviceStateInput): Promise<void>;
  applyCalibrationResult(input: ApplyCalibrationResultInput): Promise<void>;

  getDelivery(id: string): Promise<DeliveryRecord | null>;
  listDeliveries(input: ListPageInput): Promise<DeliveryRecord[]>;
  countDeliveries(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number>;
  countActiveDeliveries(deviceId?: string): Promise<number>;
  countDeliveriesByStatus(status: DeliveryStatus, since?: IsoTimestamp): Promise<number>;
  createDelivery(input: CreateDeliveryInput): Promise<DeliveryRecord>;
  verifyOtp(input: VerifyOtpInput): Promise<VerifyOtpResult>;
  cancelDelivery(input: CancelDeliveryInput): Promise<DeliveryRecord | null>;
  markFinishFlow(input: {
    deliveryId: string;
    requestId: string;
    finalWeightGrams: number;
    actuatorInferredDoorState: ActuatorInferredDoorState;
    now: IsoTimestamp;
  }): Promise<DeliveryRecord | null>;
  completeDelivery(input: CompleteDeliveryInput): Promise<DeliveryRecord | null>;
  manualCompleteDelivery(input: ManualCompleteInput): Promise<DeliveryRecord | null>;

  recordEvent(input: RecordEventInput): Promise<RecordEventResult>;
  listEventsByDelivery(deliveryId: string): Promise<DeviceEventRecord[]>;
  getNotification(id: string): Promise<NotificationRecord | null>;
  listNotifications(input: ListPageInput): Promise<NotificationRecord[]>;
  countNotifications(input: Omit<ListPageInput, 'page' | 'pageSize'>): Promise<number>;
  listNotificationsByDelivery(deliveryId: string): Promise<NotificationRecord[]>;
  retryNotification(input: RetryNotificationInput): Promise<NotificationRecord | null>;

  enqueueCalibrationCommand(input: EnqueueCalibrationInput): Promise<CommandOutboxRecord>;
  enqueueActuatorTestCommand(input: EnqueueActuatorTestInput): Promise<CommandOutboxRecord>;
  enqueueCommand(input: {
    command: MqttCommand;
    deviceId: string;
    deliveryId: string | null;
    requestId: string | null;
    expiresAt: IsoTimestamp;
    now: IsoTimestamp;
  }): Promise<CommandOutboxRecord>;
  getActiveDeliveryIdForDevice(deviceId: string): Promise<string | null>;
  listPendingCommands(limit: number, now: IsoTimestamp): Promise<CommandOutboxRecord[]>;
  countPendingCommands(now: IsoTimestamp): Promise<number>;
  expireStaleCommands(now: IsoTimestamp): Promise<number>;
  markCommandSent(commandId: string, at: IsoTimestamp): Promise<void>;
  markCommandFailed(
    commandId: string,
    error: string,
    at: IsoTimestamp,
    retryDelayMs: number,
  ): Promise<void>;
  markCommandExpired(commandId: string, error: string, at: IsoTimestamp): Promise<void>;

  incrementMetric(key: string, amount: number): Promise<void>;
  getMetric(key: string): Promise<number>;
  countOnlineDevices(): Promise<number>;
  appendAudit(input: {
    action: AuditAction;
    actorUserId: string | null;
    deliveryId: string | null;
    deviceId: string | null;
    details: Record<string, unknown>;
    createdAt?: IsoTimestamp;
  }): Promise<void>;
}
