import {
  AccessRejectReason,
  CompletionSource,
  DeliveryStatus,
  ActuatorInferredDoorState,
  maskRecipient,
  type CreateDeliveryRequest,
  type DeliveryDto,
} from '@smartbox/contracts';
import type { ApiConfig } from '../config/index.js';
import { encryptText, generateOtpCode, hashOtp, uuid } from '../domain/crypto.js';
import { Errors } from '../errors.js';
import type { BackendRepository, DeliveryRecord } from '../types.js';
import type { AuthenticatedPrincipal as Principal } from './auth.js';

const INFERRED_CLOSED_PHRASE = 'diperkirakan tertutup dari status solenoid (tanpa sensor)';

export function toDeliveryDto(
  delivery: {
    id: string;
    deviceId: string;
    status: DeliveryStatus;
    doorState: DeliveryDto['doorState'];
    actuatorInferredDoorState: DeliveryDto['actuatorInferredDoorState'];
    scaleState: DeliveryDto['scaleState'];
    lockVerified: boolean;
    completionSource: DeliveryDto['completionSource'];
    weightGrams: number | null;
    createdAt: string;
    otpExpiresAt: string;
  },
  deviceCode?: string,
): DeliveryDto {
  return {
    id: delivery.id,
    deviceId: deviceCode ?? delivery.deviceId,
    status: delivery.status,
    doorState: delivery.doorState,
    actuatorInferredDoorState: delivery.actuatorInferredDoorState,
    scaleState: delivery.scaleState,
    lockVerified: false,
    completionSource: delivery.completionSource,
    weightGrams: delivery.weightGrams,
    createdAt: delivery.createdAt,
    expiresAt: delivery.otpExpiresAt,
  };
}

interface VerifyOtpCommandInput {
  messageId: string;
  sentAt: string;
}

export class DeliveryService {
  constructor(
    private readonly repository: BackendRepository,
    private readonly config: ApiConfig,
  ) {}

  private async toDto(delivery: DeliveryRecord): Promise<DeliveryDto> {
    const device = await this.repository.findDeviceById(delivery.deviceId);
    return toDeliveryDto(delivery, device?.deviceCode);
  }

  async create(
    principal: Principal,
    request: CreateDeliveryRequest,
  ): Promise<{ delivery: DeliveryDto; otpCode: string }> {
    const device = await this.repository.findDeviceByCode(request.deviceId);
    if (!device || !device.active) {
      throw Errors.conflict('DEVICE_NOT_FOUND', 'Device is not registered or inactive');
    }

    const deliveryId = uuid();
    const otpCode = generateOtpCode();
    const otpHash = hashOtp(otpCode, this.config.otpHmacSecret, deliveryId);
    const now = new Date();
    const otpExpiresAt = new Date(now.getTime() + this.config.otpTtlSeconds * 1000).toISOString();
    const courierNumber = this.config.courierOtpEnabled ? request.courierWhatsappNumber ?? null : null;

    const notification = courierNumber
      ? {
          recipientMasked: maskRecipient(courierNumber),
          encryptedPayload: encryptText(
            `Smart Package Box OTP: ${otpCode}. Jangan bagikan kode ini.`,
            this.config.otpCipherKey,
          ),
          expiresAt: otpExpiresAt,
        }
      : null;

    const delivery = await this.repository.createDelivery({
      id: deliveryId,
      deviceId: device.id,
      otpHash,
      otpExpiresAt,
      courierWhatsappNumber: courierNumber,
      notification,
      audit: {
        actorUserId: principal.user.id,
        details: {
          deviceCode: device.deviceCode,
          hasCourierNumber: Boolean(courierNumber),
          otpTtlSeconds: this.config.otpTtlSeconds,
        },
      },
    });

    return { delivery: toDeliveryDto(delivery, device.deviceCode), otpCode };
  }

  async verifyOtp(input: {
    deviceId: string;
    transactionId: string;
    otpCode: string;
    messageId: string;
    sentAt: string;
  }): Promise<Awaited<ReturnType<BackendRepository['verifyOtp']>>> {
    const candidateHash = hashOtp(input.otpCode, this.config.otpHmacSecret, input.transactionId);
    const command: VerifyOtpCommandInput = {
      messageId: input.messageId,
      sentAt: input.sentAt,
    };
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.unlockWindowSeconds * 1000).toISOString();

    return this.repository.verifyOtp({
      deviceId: input.deviceId,
      transactionId: input.transactionId,
      candidateHash,
      now: now.toISOString(),
      policy: {
        maxAttempts: this.config.otpMaxAttempts,
        lockoutSeconds: this.config.otpLockoutSeconds,
        unlockWindowSeconds: this.config.unlockWindowSeconds,
      },
      command: {
        commandId: uuid(),
        messageId: command.messageId,
        sentAt: command.sentAt,
        expiresAt,
        graceSeconds: this.config.unlockWindowSeconds,
      },
      audit: {
        actorUserId: null,
        details: { channel: 'MQTT', result: 'PENDING' },
      },
    });
  }

  async get(id: string): Promise<DeliveryDto | null> {
    const delivery = await this.repository.getDelivery(id);
    return delivery ? this.toDto(delivery) : null;
  }

  async list(input: {
    page: number;
    pageSize: number;
    status?: DeliveryStatus;
    deviceId?: string;
    from?: string;
    to?: string;
  }): Promise<{
    items: DeliveryDto[];
    total: number;
  }> {
    let resolvedDeviceId = input.deviceId;
    if (resolvedDeviceId) {
      const byCode = await this.repository.findDeviceByCode(resolvedDeviceId);
      if (byCode) {
        resolvedDeviceId = byCode.id;
      } else {
        const byId = await this.repository.findDeviceById(resolvedDeviceId);
        if (!byId) {
          return { items: [], total: 0 };
        }
        resolvedDeviceId = byId.id;
      }
    }
    const filter = {
      ...input,
      ...(resolvedDeviceId ? { deviceId: resolvedDeviceId } : {}),
    };
    const [deliveries, total] = await Promise.all([
      this.repository.listDeliveries(filter),
      this.repository.countDeliveries(filter),
    ]);
    return { items: await Promise.all(deliveries.map((delivery) => this.toDto(delivery))), total };
  }

  async getDetail(id: string): Promise<{
    delivery: DeliveryDto;
    actuatorInferredDoorStateAtCompletion: DeliveryRecord['actuatorInferredDoorStateAtCompletion'];
    finalWeightGrams: number | null;
    otpAttemptCount: number;
    otpUsedAt: string | null;
    accessGrantedAt: string | null;
    updatedAt: string;
    events: Array<{
      id: string;
      type: string;
      topic: string;
      requestId: string | null;
      receivedAt: string;
      payloadSanitized: Record<string, unknown>;
    }>;
    notifications: Array<{
      id: string;
      deliveryId: string;
      purpose: 'OTP_COURIER' | 'DELIVERY_RECEIVED';
      status: string;
      recipientMasked: string;
      retryCount: number;
      lastError: string | null;
      sentAt: string | null;
      createdAt: string;
    }>;
  } | null> {
    const delivery = await this.repository.getDelivery(id);
    if (!delivery) return null;
    const [device, events, notifications] = await Promise.all([
      this.repository.findDeviceById(delivery.deviceId),
      this.repository.listEventsByDelivery(delivery.id),
      this.repository.listNotificationsByDelivery(delivery.id),
    ]);
    return {
      delivery: toDeliveryDto(delivery, device?.deviceCode),
      actuatorInferredDoorStateAtCompletion: delivery.actuatorInferredDoorStateAtCompletion,
      finalWeightGrams: delivery.finalWeightGrams,
      otpAttemptCount: delivery.otpAttemptCount,
      otpUsedAt: delivery.otpUsedAt,
      accessGrantedAt: delivery.accessGrantedAt,
      updatedAt: delivery.updatedAt,
      events: events.map((event) => ({
        id: event.id,
        type: event.type,
        topic: event.topic,
        requestId: event.requestId,
        receivedAt: event.receivedAt,
        payloadSanitized: event.payloadSanitized,
      })),
      notifications: notifications.map((notification) => ({
        id: notification.id,
        deliveryId: notification.deliveryId,
        purpose: notification.purpose,
        status: notification.status,
        recipientMasked: notification.recipientMasked,
        retryCount: notification.retryCount,
        lastError: notification.lastError,
        sentAt: notification.sentAt,
        createdAt: notification.createdAt,
      })),
    };
  }

  async cancel(principal: Principal, id: string): Promise<DeliveryDto | null> {
    const delivery = await this.repository.cancelDelivery({
      deliveryId: id,
      now: new Date().toISOString(),
      actorUserId: principal.user.id,
      details: { channel: 'API' },
    });
    return delivery ? this.toDto(delivery) : null;
  }

  async manualComplete(principal: Principal, id: string, reason: string | null): Promise<DeliveryDto | null> {
    const ownerNumber = this.config.ownerWhatsappNumber ?? null;
    const notification = ownerNumber
      ? {
          recipient: ownerNumber,
          recipientMasked: maskRecipient(ownerNumber),
          encryptedPayload: encryptText(
            `Smart Package Box: transaksi selesai secara manual oleh owner. ${INFERRED_CLOSED_PHRASE}.`,
            this.config.otpCipherKey,
          ),
        }
      : null;

    const delivery = await this.repository.manualCompleteDelivery({
      deliveryId: id,
      now: new Date().toISOString(),
      reason,
      actorUserId: principal.user.id,
      notification,
    });
    return delivery ? this.toDto(delivery) : null;
  }

  async completeFromDevice(input: {
    deliveryId: string;
    requestId: string | null;
    finalWeightGrams: number;
    actuatorInferredDoorState: ActuatorInferredDoorState;
    receivedAt: string;
  }): Promise<{ ok: boolean; delivery: DeliveryDto | null }> {
    if (!this.config.q15RiskAccepted) {
      return { ok: false, delivery: null };
    }
    if (input.actuatorInferredDoorState !== ActuatorInferredDoorState.INFERRED_CLOSED) {
      return { ok: false, delivery: null };
    }

    const ownerNumber = this.config.ownerWhatsappNumber ?? null;
    const notification = ownerNumber
      ? {
          recipient: ownerNumber,
          recipientMasked: maskRecipient(ownerNumber),
          encryptedPayload: encryptText(
            `Smart Package Box: paket diterima. Pintu ${INFERRED_CLOSED_PHRASE}.`,
            this.config.otpCipherKey,
          ),
        }
      : null;

    const delivery = await this.repository.completeDelivery({
      deliveryId: input.deliveryId,
      requestId: input.requestId,
      source: CompletionSource.SOLENOID_INFERRED,
      finalWeightGrams: input.finalWeightGrams,
      actuatorInferredDoorState: input.actuatorInferredDoorState,
      now: input.receivedAt,
      q15RiskAccepted: this.config.q15RiskAccepted,
      notification,
      audit: {
        actorUserId: null,
        details: {
          channel: 'MQTT',
          source: CompletionSource.SOLENOID_INFERRED,
          doorState: 'UNKNOWN',
          lockVerified: false,
        },
      },
    });

    return {
      ok: Boolean(delivery),
      delivery: delivery ? await this.toDto(delivery) : null,
    };
  }
}

export function rejectReasonMessage(reason: AccessRejectReason): string {
  const messages: Record<AccessRejectReason, string> = {
    INVALID_OTP: 'Kode OTP tidak valid.',
    EXPIRED_OTP: 'Kode OTP kedaluwarsa.',
    OTP_ALREADY_USED: 'Kode OTP sudah digunakan.',
    OTP_LOCKED_OUT: 'Terlalu banyak percobaan. Coba lagi nanti.',
    NO_ACTIVE_TRANSACTION: 'Tidak ada transaksi aktif.',
    DEVICE_NOT_READY: 'Perangkat belum siap.',
    TRANSACTION_MISMATCH: 'Transaksi tidak cocok.',
    INTERNAL_ERROR: 'Gangguan internal. Coba lagi.',
  };
  return messages[reason];
}

