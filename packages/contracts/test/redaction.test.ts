import { describe, expect, it } from 'vitest';
import {
  findSensitiveKeys,
  maskRecipient,
  otpCourierOutboxSchema,
  redactEventForLog,
  sanitizeEventPayload,
  sanitizeLogContext,
} from '../src/index.js';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';
const SENT_AT = '2026-12-20T00:00:00.000Z';

const envelope = {
  schemaVersion: 1,
  messageId: UUID_A,
  deviceId: 'spb-001',
  transactionId: UUID_B,
  sentAt: SENT_AT,
  type: 'otp.verify-request',
};

describe('redaction contracts', () => {
  it('never emits otpCode or courier number into payloadSanitized', () => {
    const event = {
      ...envelope,
      data: {
        otpCode: '123456',
        inputSource: 'KEYPAD',
        courierWhatsappNumber: '+6281234567890',
      },
    };

    const sanitized = redactEventForLog(event);
    const serialized = JSON.stringify(sanitized);

    expect(serialized).not.toContain('otpCode');
    expect(serialized).not.toContain('123456');
    expect(serialized).not.toContain('courierWhatsappNumber');
    expect(serialized).not.toContain('6281234567890');
    expect(sanitized.data).toEqual({ inputSource: 'KEYPAD' });
    expect(findSensitiveKeys(sanitized)).toEqual([]);
  });

  it('allow-lists fields per event type', () => {
    const data = sanitizeEventPayload('actuator.inferred-state', {
      actuatorInferredDoorState: 'INFERRED_CLOSED',
      lockActuatorState: 'LOCK_COMMAND_APPLIED',
      lockVerified: false,
      otpCode: '654321',
      debugSecret: 'do-not-log',
    });

    expect(data).toEqual({
      actuatorInferredDoorState: 'INFERRED_CLOSED',
      lockActuatorState: 'LOCK_COMMAND_APPLIED',
      lockVerified: false,
    });
  });

  it('redacts nested sensitive keys and six-digit strings in generic log context', () => {
    const sanitized = sanitizeLogContext({
      note: 'kode 123456 diterima',
      nested: {
        password: 'rahasia',
        authorization: 'Bearer token',
        safe: 'ok',
      },
    });

    expect(sanitized).toEqual({
      note: 'kode [REDACTED] diterima',
      nested: { safe: 'ok' },
    });
  });

  it('masks the courier recipient', () => {
    expect(maskRecipient('+6281234567890')).toBe('+628****7890');
    expect(maskRecipient('123')).toBe('[REDACTED]');
  });

  it('accepts only ciphertext for the OTP courier outbox', () => {
    const valid = {
      id: UUID_A,
      deliveryId: UUID_B,
      purpose: 'OTP_COURIER',
      recipientMasked: maskRecipient('+6281234567890'),
      ciphertext: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=',
      iv: 'QUJDREVGR0hJSktMTU5PQQ==',
      authTag: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo=',
      expiresAt: '2026-12-20T00:05:00.000Z',
      createdAt: SENT_AT,
    };

    expect(otpCourierOutboxSchema.safeParse(valid).success).toBe(true);
    expect(otpCourierOutboxSchema.safeParse({ ...valid, otpCode: '123456' }).success).toBe(false);
    expect(otpCourierOutboxSchema.safeParse({ ...valid, ciphertext: '123456' }).success).toBe(false);
  });
});
