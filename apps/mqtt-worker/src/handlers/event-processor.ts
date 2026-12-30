import {
  DeviceState,
  SCHEMA_VERSION,
  TOPIC_METADATA,
  eventSanitizedFields,
  parseDeviceTopic,
  parseMqttEvent,
  type MqttCommand,
  type MqttEvent,
} from '@smartbox/contracts';
import {
  CommandService,
  DeliveryService,
  uuid,
  type BackendRepository,
  type CommandOutboxRecord,
} from '@smartbox/api';
import type { WorkerConfig } from '../config.js';
import type { EventProcessingResult, WorkerServices } from '../types.js';

function sanitizedData(event: MqttEvent): Record<string, unknown> {
  const allowed = eventSanitizedFields[event.type];
  const data = event.data as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of allowed) {
    if (key in data) result[key] = data[key];
  }
  return result;
}

export class WorkerEventProcessor {
  private readonly repository: BackendRepository;
  private readonly config: WorkerConfig;
  private readonly logger: WorkerServices['logger'];
  private readonly deliveryService: DeliveryService;
  private readonly commandService: CommandService;

  constructor(services: WorkerServices) {
    this.repository = services.repository;
    this.config = services.config;
    this.logger = services.logger;
    this.deliveryService = new DeliveryService(services.repository, services.config);
    this.commandService = new CommandService(services.repository);
  }

  async processMessage(topic: string, payload: Buffer | string): Promise<EventProcessingResult> {
    try {
      const parsedTopic = parseDeviceTopic(topic);
      if (TOPIC_METADATA[parsedTopic.suffix].direction !== 'device-to-backend') {
        return { ok: false, reason: 'UNSUBSCRIBED_TOPIC' };
      }

      const decoded = typeof payload === 'string' ? payload : payload.toString('utf8');
      const event = parseMqttEvent(JSON.parse(decoded));
      if (event.deviceId !== parsedTopic.deviceId) {
        return { ok: false, reason: 'DEVICE_TOPIC_MISMATCH' };
      }

      const device =
        (await this.repository.findDeviceByCode(event.deviceId)) ??
        (await this.repository.findDeviceById(event.deviceId));
      if (!device) {
        return { ok: false, reason: 'DEVICE_NOT_FOUND', type: event.type };
      }

      const receivedAt = new Date().toISOString();
      const recorded = await this.repository.recordEvent({
        messageId: event.messageId,
        deviceId: device.id,
        deliveryId: event.transactionId,
        requestId: event.type === 'otp.verify-request' ? null : this.requestIdOf(event),
        type: event.type,
        topic,
        schemaVersion: event.schemaVersion,
        receivedAt,
        payloadSanitized: sanitizedData(event),
      });

      if (recorded.duplicate) {
        this.logger.info('worker.event_duplicate', {
          messageId: event.messageId,
          deviceId: device.id,
          type: event.type,
        });
        return { ok: true, duplicate: true, type: event.type, deliveryId: event.transactionId };
      }

      await this.handle(event, device.id, receivedAt);
      return { ok: true, duplicate: false, type: event.type, deliveryId: event.transactionId };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn('worker.event_rejected', {
        error: message,
        topic,
      });
      return { ok: false, reason: 'INVALID_EVENT' };
    }
  }

  private requestIdOf(event: MqttEvent): string | null {
    if (event.type === 'delivery.finish-request' || event.type === 'delivery.completed') {
      return event.data.requestId;
    }
    if (event.type === 'maintenance.calibration-result') return event.data.requestId;
    return null;
  }

  private async handle(event: MqttEvent, deviceId: string, receivedAt: string): Promise<void> {
    switch (event.type) {
      case 'otp.verify-request': {
        await this.deliveryService.verifyOtp({
          deviceId,
          transactionId: event.transactionId ?? null,
          otpCode: event.data.otpCode,
          messageId: event.messageId,
          sentAt: event.sentAt,
        });
        return;
      }

      case 'access.ack': {
        await this.repository.updateDeviceState({
          deviceId,
          receivedAt,
          connection: 'online',
          deviceState: event.data.state,
        });
        return;
      }

      case 'door.state': {
        // No reed switch is trusted in Phase 3. The event is stored as UNKNOWN only.
        return;
      }

      case 'actuator.inferred-state': {
        await this.repository.updateDeviceState({
          deviceId,
          receivedAt,
          connection: 'online',
          actuatorInferredDoorState: event.data.actuatorInferredDoorState,
          lockActuatorState: event.data.lockActuatorState,
        });
        return;
      }

      case 'scale.reading': {
        await this.repository.updateDeviceState({
          deviceId,
          receivedAt,
          connection: 'online',
          scaleState: event.data.scaleState,
          lastWeightGrams: event.data.weightGrams,
          lastWeightAt: receivedAt,
        });
        return;
      }

      case 'delivery.finish-request': {
        const activeDeliveryId = await this.commandService.activeDeliveryId(deviceId);
        const accepted =
          activeDeliveryId !== null &&
          event.data.weightGrams >= this.config.minPackageWeightGrams &&
          event.data.scaleState === 'READY';
        const reason = accepted
          ? undefined
          : activeDeliveryId === null
            ? 'NO_ACTIVE_TRANSACTION'
            : event.data.weightGrams < this.config.minPackageWeightGrams
              ? 'WEIGHT_BELOW_MINIMUM'
              : 'SCALE_NOT_READY';
        if (accepted && event.transactionId) {
          await this.repository.markFinishFlow({
            deliveryId: event.transactionId,
            requestId: event.data.requestId,
            finalWeightGrams: event.data.weightGrams,
            actuatorInferredDoorState: event.data.actuatorInferredDoorState,
            now: receivedAt,
          });
        }
        await this.enqueue(
          deviceId,
          event.transactionId,
          receivedAt,
          {
            schemaVersion: SCHEMA_VERSION,
            messageId: uuid(),
            deviceId,
            transactionId: event.transactionId,
            sentAt: receivedAt,
            type: 'delivery.finish-result',
            commandId: uuid(),
            expiresAt: this.expiresAt(receivedAt, this.config.finishResultTtlSeconds),
            data: {
              requestId: event.data.requestId,
              accepted,
              ...(reason ? { reason } : {}),
            },
          },
          event.data.requestId,
        );
        return;
      }

      case 'delivery.completed': {
        const deliveryId = event.transactionId ?? (await this.commandService.activeDeliveryId(deviceId));
        const result = await this.deliveryService.completeFromDevice({
          deliveryId: deliveryId ?? '',
          requestId: event.data.requestId,
          finalWeightGrams: event.data.finalWeightGrams,
          actuatorInferredDoorState: event.data.actuatorInferredDoorState,
          receivedAt,
        });

        if (!result.ok) {
          const reason = this.config.q15RiskAccepted
            ? 'INFERRED_CLOSED_REQUIRED'
            : 'Q15_RISK_NOT_ACCEPTED';
          await this.enqueue(
            deviceId,
            event.transactionId,
            receivedAt,
            {
              schemaVersion: SCHEMA_VERSION,
              messageId: uuid(),
              deviceId,
              transactionId: event.transactionId,
              sentAt: receivedAt,
              type: 'delivery.finish-result',
              commandId: uuid(),
              expiresAt: this.expiresAt(receivedAt, this.config.finishResultTtlSeconds),
              data: { requestId: event.data.requestId, accepted: false, reason },
            },
            event.data.requestId,
          );
        }
        return;
      }

      case 'device.health': {
        await this.repository.updateDeviceState({
          deviceId,
          receivedAt,
          connection: event.data.connection,
          deviceState: event.data.deviceState,
          firmwareVersion: event.data.firmwareVersion,
        });
        return;
      }

      case 'sync.request': {
        const device = await this.repository.findDeviceById(deviceId);
        const activeTransactionId = await this.commandService.activeDeliveryId(deviceId);
        await this.enqueue(
          deviceId,
          event.transactionId,
          receivedAt,
          {
            schemaVersion: SCHEMA_VERSION,
            messageId: uuid(),
            deviceId,
            transactionId: event.transactionId,
            sentAt: receivedAt,
            type: 'sync.response',
            commandId: uuid(),
            expiresAt: this.expiresAt(receivedAt, this.config.finishResultTtlSeconds),
            data: {
              syncedAt: receivedAt,
              deviceState: device?.deviceState ?? DeviceState.IDLE_LOCKED,
              activeTransactionId,
              serverTime: receivedAt,
            },
          },
          null,
        );
        return;
      }

      case 'maintenance.calibration-result': {
        await this.repository.applyCalibrationResult({
          deviceId,
          requestId: event.data.requestId,
          status: event.data.status,
          scaleState: event.data.scaleState,
          calibrationFactor: event.data.calibrationFactor ?? null,
          receivedAt,
        });
        return;
      }
    }
  }

  private expiresAt(receivedAt: string, seconds: number): string {
    return new Date(Date.parse(receivedAt) + seconds * 1000).toISOString();
  }

  private async enqueue(
    deviceId: string,
    transactionId: string | null,
    receivedAt: string,
    command: MqttCommand,
    requestId: string | null,
  ): Promise<CommandOutboxRecord> {
    return this.commandService.enqueue({
      command,
      deviceId,
      deliveryId: transactionId,
      requestId,
      expiresAt: command.expiresAt,
      now: receivedAt,
    });
  }
}

