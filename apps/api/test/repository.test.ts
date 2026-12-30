import { describe, expect, it } from 'vitest';
import {
  AccessRejectReason,
  AuditAction,
  CompletionSource,
  DeliveryStatus,
  ActuatorInferredDoorState,
  ScaleState,
} from '@smartbox/contracts';
import { hashOtp, uuid } from '../src/domain/crypto.js';
import { testRepository } from './helpers.js';

const OTP_SECRET = 'test-otp-hmac-secret-0123456789';

async function issueDelivery(repository: Awaited<ReturnType<typeof testRepository>>, code = '123456') {
  const id = uuid();
  const device = await repository.findDeviceByCode('spb-001');
  if (!device) throw new Error('seed device missing');
  await repository.createDelivery({
    id,
    deviceId: device.id,
    otpHash: hashOtp(code, OTP_SECRET, id),
    otpExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    courierWhatsappNumber: '+6281234567890',
    notification: {
      recipientMasked: '+62812••••7890',
      encryptedPayload: { ciphertext: 'cipher', iv: 'iv', authTag: 'tag' },
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
    },
    audit: { actorUserId: null, details: {} },
  });
  return { id, device };
}

describe('MemoryBackendRepository', () => {
  it('verifies OTP atomically and enqueues a non-retained grant command on the device code topic', async () => {
    const repository = await testRepository();
    const { id, device } = await issueDelivery(repository);
    const now = new Date();
    const result = await repository.verifyOtp({
      deviceId: device.id,
      transactionId: id,
      verifyCandidate: (deliveryId: string) => hashOtp('123456', OTP_SECRET, deliveryId),
      now: now.toISOString(),
      policy: { maxAttempts: 5, lockoutSeconds: 60, unlockWindowSeconds: 20 },
      command: {
        commandId: uuid(),
        messageId: uuid(),
        sentAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 20_000).toISOString(),
        graceSeconds: 20,
      },
      audit: { actorUserId: null, details: {} },
    });

    expect(result.ok).toBe(true);
    expect(result.delivery?.status).toBe(DeliveryStatus.ACCESS_GRANTED);
    expect(result.delivery?.otpUsedAt).toBe(now.toISOString());
    expect(result.command?.topic).toBe('smartbox/v1/spb-001/commands/access/grant');
    expect(result.command?.payload.deviceId).toBe('spb-001');
    expect(result.command?.retained).toBe(false);
    expect(result.command?.qos).toBe(1);
  });

  it('locks out after max attempts and rejects without leaking remaining attempts below zero', async () => {
    const repository = await testRepository();
    const { id, device } = await issueDelivery(repository);
    let lastResult: Awaited<ReturnType<typeof repository.verifyOtp>> | undefined;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const now = new Date();
      lastResult = await repository.verifyOtp({
        deviceId: device.id,
        transactionId: id,
        verifyCandidate: (deliveryId: string) => hashOtp('999999', OTP_SECRET, deliveryId),
        now: now.toISOString(),
        policy: { maxAttempts: 5, lockoutSeconds: 60, unlockWindowSeconds: 20 },
        command: {
          commandId: uuid(),
          messageId: uuid(),
          sentAt: now.toISOString(),
          expiresAt: new Date(now.getTime() + 20_000).toISOString(),
          graceSeconds: 20,
        },
        audit: { actorUserId: null, details: {} },
      });
    }

    const result = lastResult;
    expect(result?.ok).toBe(false);
    if (!result || result.ok) {
      throw new Error('expected the final OTP attempt to be rejected');
    }
    expect(result.reason).toBe(AccessRejectReason.OTP_LOCKED_OUT);
    expect(result.remainingAttempts).toBe(0);
    expect(result.command?.topic).toBe('smartbox/v1/spb-001/commands/access/reject');
    expect((await repository.getDelivery(id))?.status).toBe(DeliveryStatus.LOCKED_OUT);
  });

  it('rejects replayed OTP after first success', async () => {
    const repository = await testRepository();
    const { id, device } = await issueDelivery(repository);
    const now = new Date();
    const input = {
      deviceId: device.id,
      transactionId: id,
      verifyCandidate: (deliveryId: string) => hashOtp('123456', OTP_SECRET, deliveryId),
      now: now.toISOString(),
      policy: { maxAttempts: 5, lockoutSeconds: 60, unlockWindowSeconds: 20 },
      command: {
        commandId: uuid(),
        messageId: uuid(),
        sentAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 20_000).toISOString(),
        graceSeconds: 20,
      },
      audit: { actorUserId: null, details: {} },
    };

    expect((await repository.verifyOtp(input)).ok).toBe(true);
    const replay = await repository.verifyOtp(input);
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.reason).toBe(AccessRejectReason.OTP_ALREADY_USED);
  });

  it('deduplicates events by messageId and requestId', async () => {
    const repository = await testRepository();
    const device = await repository.findDeviceByCode('spb-001');
    if (!device) throw new Error('seed device missing');
    const messageId = uuid();
    const requestId = uuid();

    const first = await repository.recordEvent({
      messageId,
      deviceId: device.id,
      deliveryId: null,
      requestId,
      type: 'delivery.finish-request',
      topic: 'smartbox/v1/spb-001/events/delivery/finish-request',
      schemaVersion: 1,
      receivedAt: new Date().toISOString(),
      payloadSanitized: { requestId, weightGrams: 100 },
    });
    const duplicateMessage = await repository.recordEvent({
      ...first.event,
      payloadSanitized: { requestId, weightGrams: 999 },
    });
    const duplicateRequest = await repository.recordEvent({
      ...first.event,
      messageId: uuid(),
      deliveryId: null,
    });

    expect(first.duplicate).toBe(false);
    expect(duplicateMessage.duplicate).toBe(true);
    expect(duplicateRequest.duplicate).toBe(true);
  });

  it('guards inferred completion behind the Q15 waiver and never asserts physical lock', async () => {
    const repository = await testRepository();
    const { id, device } = await issueDelivery(repository);
    const now = new Date();
    await repository.verifyOtp({
      deviceId: device.id,
      transactionId: id,
      verifyCandidate: (deliveryId: string) => hashOtp('123456', OTP_SECRET, deliveryId),
      now: now.toISOString(),
      policy: { maxAttempts: 5, lockoutSeconds: 60, unlockWindowSeconds: 20 },
      command: {
        commandId: uuid(),
        messageId: uuid(),
        sentAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 20_000).toISOString(),
        graceSeconds: 20,
      },
      audit: { actorUserId: null, details: {} },
    });

    const baseInput = {
      deliveryId: id,
      requestId: null,
      source: CompletionSource.SOLENOID_INFERRED,
      finalWeightGrams: 150,
      actuatorInferredDoorState: ActuatorInferredDoorState.INFERRED_CLOSED,
      now: new Date().toISOString(),
      notification: null,
      audit: { actorUserId: null, details: {} },
    };

    expect(await repository.completeDelivery({ ...baseInput, q15RiskAccepted: false })).toBeNull();
    const completed = await repository.completeDelivery({ ...baseInput, q15RiskAccepted: true });
    expect(completed?.status).toBe(DeliveryStatus.COMPLETED);
    expect(completed?.completionSource).toBe(CompletionSource.SOLENOID_INFERRED);
    expect(completed?.doorState).toBe('UNKNOWN');
    expect(completed?.lockVerified).toBe(false);
    expect(completed?.actuatorInferredDoorStateAtCompletion).toBe(
      ActuatorInferredDoorState.INFERRED_CLOSED,
    );
  });

  it('rejects calibration while a transaction is active', async () => {
    const repository = await testRepository();
    const { device } = await issueDelivery(repository);
    const now = new Date();

    await expect(
      repository.enqueueCalibrationCommand({
        deviceId: device.id,
        requestId: uuid(),
        commandId: uuid(),
        messageId: uuid(),
        action: 'TARE',
        calibrationFactor: null,
        expiresAt: new Date(now.getTime() + 30_000).toISOString(),
        now: now.toISOString(),
        actorUserId: uuid(),
        audit: { action: AuditAction.CALIBRATION_TARE, details: {} },
      }),
    ).rejects.toMatchObject({ code: 'DEVICE_BUSY' });
  });

  it('allows calibration on an idle device while another device has an active delivery', async () => {
    const repository = await testRepository();
    await issueDelivery(repository);
    repository.seedDevice('spb-002');
    const idleDevice = await repository.findDeviceByCode('spb-002');
    if (!idleDevice) throw new Error('second seed device missing');
    const now = new Date();

    const command = await repository.enqueueCalibrationCommand({
      deviceId: idleDevice.id,
      requestId: uuid(),
      commandId: uuid(),
      messageId: uuid(),
      action: 'TARE',
      calibrationFactor: null,
      expiresAt: new Date(now.getTime() + 30_000).toISOString(),
      now: now.toISOString(),
      actorUserId: uuid(),
      audit: { action: AuditAction.CALIBRATION_TARE, details: {} },
    });

    expect(command.topic).toBe('smartbox/v1/spb-002/commands/maintenance/calibration');
    expect(command.payload.deviceId).toBe('spb-002');
  });

  it('stores scale state as advisory only and persists live weight telemetry', async () => {
    const repository = await testRepository();
    const device = await repository.findDeviceByCode('spb-001');
    if (!device) throw new Error('seed device missing');
    const receivedAt = new Date().toISOString();
    await repository.updateDeviceState({
      deviceId: device.id,
      receivedAt,
      scaleState: ScaleState.UNSTABLE,
      lastWeightGrams: 235,
      lastWeightAt: receivedAt,
      actuatorInferredDoorState: ActuatorInferredDoorState.INFERRED_OPEN,
      lockActuatorState: 'UNLOCK_COMMAND_APPLIED',
    });
    const updated = await repository.findDeviceById(device.id);
    expect(updated?.scaleState).toBe(ScaleState.UNSTABLE);
    expect(updated?.lastWeightGrams).toBe(235);
    expect(updated?.lastWeightAt).toBe(receivedAt);
    expect(updated?.doorState).toBe('UNKNOWN');
    expect(updated?.lockVerified).toBe(false);
    expect(updated?.actuatorInferredDoorState).toBe(ActuatorInferredDoorState.INFERRED_OPEN);
  });
});
