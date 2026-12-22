import { describe, expect, it } from 'vitest';
import {
  ActuatorInferredDoorState,
  CompletionSource,
  DeliveryStatus,
  NotificationPurpose,
  SCHEMA_VERSION,
  actuatorTestRequestSchema,
  createDeliveryRequestSchema,
  deviceTopic,
  effectiveStatus,
  isCommandExpired,
  manualCompleteRequestSchema,
  mqttEnvelopeBaseSchema,
  parseDeviceTopic,
  parseMqttCommand,
  parseMqttEvent,
  topicMetadata,
} from '../src/index.js';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const SENT_AT = '2026-12-20T00:00:00.000Z';

const envelope = {
  schemaVersion: SCHEMA_VERSION,
  messageId: UUID_A,
  deviceId: 'spb-001',
  transactionId: UUID_B,
  sentAt: SENT_AT,
};

describe('Phase 0 contracts', () => {
  it('accepts a valid envelope and rejects unknown schemaVersion', () => {
    expect(mqttEnvelopeBaseSchema.safeParse({ ...envelope, type: 'device.health', data: {} }).success).toBe(true);
    expect(mqttEnvelopeBaseSchema.safeParse({ ...envelope, schemaVersion: 999, type: 'device.health', data: {} }).success).toBe(false);
    expect(mqttEnvelopeBaseSchema.safeParse({ ...envelope, messageId: 'not-a-uuid', type: 'device.health', data: {} }).success).toBe(false);
  });

  it('builds topics only for a valid device and exposes QoS metadata', () => {
    const grantTopic = deviceTopic('spb-001', 'commands/access/grant');
    expect(grantTopic).toBe('smartbox/v1/spb-001/commands/access/grant');
    expect(parseDeviceTopic(grantTopic)).toEqual({ deviceId: 'spb-001', suffix: 'commands/access/grant' });
    expect(topicMetadata(grantTopic)).toEqual({ qos: 1, retained: false, direction: 'backend-to-device' });
    expect(topicMetadata(deviceTopic('spb-001', 'status'))).toEqual({
      qos: 1,
      retained: true,
      direction: 'device-status',
    });
    expect(() => deviceTopic('../admin', 'status')).toThrow();
    expect(() => parseDeviceTopic('other/v1/spb-001/status')).toThrow();
  });

  it('validates component testing commands and explicit confirmation', () => {
    const command = {
      ...envelope,
      transactionId: null,
      type: 'maintenance.actuator-test',
      commandId: UUID_B,
      expiresAt: '2026-12-20T00:00:15.000Z',
      data: { requestId: UUID_A, action: 'LOCK', reason: 'bench test' },
    };
    expect(parseMqttCommand(command).type).toBe('maintenance.actuator-test');
    expect(parseMqttCommand({ ...command, data: { ...command.data, action: 'UNLOCK' } }).type).toBe(
      'maintenance.actuator-test',
    );
    expect(() => parseMqttCommand({ ...command, data: { ...command.data, action: 'TOGGLE' } })).toThrow();
    expect(actuatorTestRequestSchema.safeParse({ action: 'UNLOCK', confirmActuatorTest: true }).success).toBe(true);
    expect(actuatorTestRequestSchema.safeParse({ action: 'UNLOCK' }).success).toBe(false);
    expect(actuatorTestRequestSchema.safeParse({ action: 'UNLOCK', confirmActuatorTest: false }).success).toBe(false);
  });

  it('validates actuator inference events without claiming door state or lock verification', () => {
    const event = {
      ...envelope,
      type: 'actuator.inferred-state',
      data: {
        actuatorInferredDoorState: ActuatorInferredDoorState.INFERRED_CLOSED,
        lockActuatorState: 'LOCK_COMMAND_APPLIED',
        lockVerified: false,
      },
    };

    expect(parseMqttEvent(event).type).toBe('actuator.inferred-state');

    expect(() =>
      parseMqttEvent({
        ...event,
        data: { ...event.data, lockVerified: true },
      }),
    ).toThrow();

    expect(() =>
      parseMqttEvent({
        ...event,
        data: { ...event.data, actuatorInferredDoorState: 'CLOSED' },
      }),
    ).toThrow();
  });

  it('only accepts SOLENOID_INFERRED for inferred completion events', () => {
    const event = {
      ...envelope,
      type: 'delivery.completed',
      data: {
        requestId: UUID_B,
        finalWeightGrams: 150,
        weightStable: true,
        doorState: 'UNKNOWN',
        actuatorInferredDoorState: 'INFERRED_CLOSED',
        lockActuatorState: 'LOCK_COMMAND_APPLIED',
        lockVerified: false,
        completionSource: CompletionSource.SOLENOID_INFERRED,
      },
    };

    expect(parseMqttEvent(event).type).toBe('delivery.completed');
    expect(() =>
      parseMqttEvent({
        ...event,
        data: { ...event.data, completionSource: CompletionSource.MANUAL_ADMIN },
      }),
    ).toThrow();
    expect(() =>
      parseMqttEvent({
        ...event,
        data: { ...event.data, doorState: 'CLOSED' },
      }),
    ).toThrow();
  });

  it('requires commandId and enforces expiry', () => {
    const command = {
      ...envelope,
      type: 'access.grant',
      commandId: UUID_A,
      expiresAt: '2026-12-20T00:00:30.000Z',
      data: {
        action: 'UNLOCK',
        grantedAt: SENT_AT,
        graceSeconds: 20,
      },
    };

    expect(parseMqttCommand(command).commandId).toBe(UUID_A);
    expect(isCommandExpired(command, new Date('2026-12-20T00:00:10.000Z'))).toBe(false);
    expect(isCommandExpired(command, new Date('2026-12-20T00:00:31.000Z'))).toBe(true);
    expect(() => parseMqttCommand({ ...command, commandId: undefined })).toThrow();
  });

  it('validates API DTOs for courier number and manual fallback', () => {
    expect(createDeliveryRequestSchema.safeParse({ deviceId: 'spb-001' }).success).toBe(true);
    expect(createDeliveryRequestSchema.safeParse({ deviceId: 'spb-001', courierWhatsappNumber: '+6281234567890' }).success).toBe(true);
    expect(createDeliveryRequestSchema.safeParse({ deviceId: 'SPB-001' }).success).toBe(false);
    expect(manualCompleteRequestSchema.safeParse({ confirmPhysicalVerification: true }).success).toBe(true);
    expect(manualCompleteRequestSchema.safeParse({ confirmPhysicalVerification: false }).success).toBe(false);
  });

  it('exposes the exact owner decisions in enums and effective status', () => {
    expect(Object.values(NotificationPurpose)).toEqual(['OTP_COURIER', 'DELIVERY_RECEIVED']);
    expect(CompletionSource.SOLENOID_INFERRED).toBe('SOLENOID_INFERRED');
    expect(ActuatorInferredDoorState.INFERRED_CLOSED).toBe('INFERRED_CLOSED');
    expect(effectiveStatus(DeliveryStatus.COMPLETED, 'SENT')).toBe('DELIVERED');
    expect(effectiveStatus(DeliveryStatus.COMPLETED, 'FAILED')).toBe(DeliveryStatus.COMPLETED);
  });
});
