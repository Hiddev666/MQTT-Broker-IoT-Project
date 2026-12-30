import { describe, expect, it } from 'vitest';
import {
  hashOtp,
  uuid,
  type MemoryBackendRepository,
} from '@smartbox/api';
import { DeliveryStatus } from '@smartbox/contracts';
import { WorkerEventProcessor } from '../src/handlers/event-processor.js';
import { silentLogger, workerRepository, workerTestConfig } from './helpers.js';

const OTP_SECRET = 'test-otp-hmac-secret-0123456789';

async function issueDelivery(repository: MemoryBackendRepository, otpCode = '123456') {
  const device = await repository.findDeviceByCode('spb-001');
  if (!device) throw new Error('missing seed device');
  const id = uuid();
  await repository.createDelivery({
    id,
    deviceId: device.id,
    otpHash: hashOtp(otpCode, OTP_SECRET, id),
    otpExpiresAt: new Date(Date.now() + 300_000).toISOString(),
    courierWhatsappNumber: null,
    notification: null,
    audit: { actorUserId: null, details: {} },
  });
  return { id, device };
}

function envelope(
  type: string,
  suffix: string,
  data: Record<string, unknown>,
  transactionId: string | null = null,
  messageId = uuid(),
) {
  return {
    topic: `smartbox/v1/spb-001/${suffix}`,
    payload: JSON.stringify({
      schemaVersion: 1,
      messageId,
      deviceId: 'spb-001',
      transactionId,
      sentAt: new Date().toISOString(),
      type,
      data,
    }),
  };
}

describe('MQTT worker event processor', () => {
  it('verifies OTP when transactionId is null (pre-grant) by resolving active delivery for device', async () => {
    const repository = await workerRepository();
    const config = workerTestConfig();
    const processor = new WorkerEventProcessor({ repository, config, logger: silentLogger() });
    const { id } = await issueDelivery(repository);
    const verify = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '123456', inputSource: 'KEYPAD' },
      null,
      uuid(),
    );

    const result = await processor.processMessage(verify.topic, verify.payload);
    expect(result).toMatchObject({ ok: true, duplicate: false, type: 'otp.verify-request' });
    expect((await repository.getDelivery(id))?.status).toBe(DeliveryStatus.ACCESS_GRANTED);
    expect(repository.listCommandOutbox()).toHaveLength(1);
    expect(repository.listCommandOutbox()[0]?.topic).toBe('smartbox/v1/spb-001/commands/access/grant');
  });
  it('handles OTP verification once and queues a grant command on the device code topic', async () => {
    const repository = await workerRepository();
    const config = workerTestConfig();
    const processor = new WorkerEventProcessor({ repository, config, logger: silentLogger() });
    const { id } = await issueDelivery(repository);
    const messageId = uuid();
    const verify = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '123456', inputSource: 'KEYPAD' },
      id,
      messageId,
    );

    const first = await processor.processMessage(verify.topic, verify.payload);
    expect(first).toMatchObject({ ok: true, duplicate: false, type: 'otp.verify-request' });
    expect((await repository.getDelivery(id))?.status).toBe(DeliveryStatus.ACCESS_GRANTED);
    expect(repository.listCommandOutbox()).toHaveLength(1);
    expect(repository.listCommandOutbox()[0]?.topic).toBe('smartbox/v1/spb-001/commands/access/grant');

    const duplicate = await processor.processMessage(verify.topic, verify.payload);
    expect(duplicate).toMatchObject({ ok: true, duplicate: true });
    expect(repository.listCommandOutbox()).toHaveLength(1);
  });

  it('never stores OTP plaintext in sanitized device events', async () => {
    const repository = await workerRepository();
    const processor = new WorkerEventProcessor({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
    });
    const { id } = await issueDelivery(repository);
    const verify = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '123456', inputSource: 'KEYPAD' },
      id,
    );

    await processor.processMessage(verify.topic, verify.payload);
    expect(JSON.stringify(repository.listEventsRaw())).not.toContain('123456');
  });

  it('rejects invalid schema without changing state or enqueueing commands', async () => {
    const repository = await workerRepository();
    const processor = new WorkerEventProcessor({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
    });
    const { id } = await issueDelivery(repository);
    const invalid = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '12', inputSource: 'KEYPAD' },
      id,
    );

    const result = await processor.processMessage(invalid.topic, invalid.payload);
    expect(result).toMatchObject({ ok: false, reason: 'INVALID_EVENT' });
    expect((await repository.getDelivery(id))?.status).toBe('OTP_ISSUED');
    expect(repository.listCommandOutbox()).toHaveLength(0);
  });

  it('blocks solenoid-inferred completion until the Q15 waiver is accepted', async () => {
    const blockedRepository = await workerRepository();
    const blockedConfig = workerTestConfig({ Q15_RISK_ACCEPTED: false });
    const blockedProcessor = new WorkerEventProcessor({
      repository: blockedRepository,
      config: blockedConfig,
      logger: silentLogger(),
    });
    const blockedDelivery = await issueDelivery(blockedRepository);
    const verify = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '123456', inputSource: 'KEYPAD' },
      blockedDelivery.id,
    );
    await blockedProcessor.processMessage(verify.topic, verify.payload);

    const completed = envelope(
      'delivery.completed',
      'events/delivery/completed',
      {
        requestId: uuid(),
        finalWeightGrams: 150,
        weightStable: true,
        doorState: 'UNKNOWN',
        actuatorInferredDoorState: 'INFERRED_CLOSED',
        lockActuatorState: 'LOCK_COMMAND_APPLIED',
        lockVerified: false,
        completionSource: 'SOLENOID_INFERRED',
      },
      blockedDelivery.id,
    );
    await blockedProcessor.processMessage(completed.topic, completed.payload);
    expect((await blockedRepository.getDelivery(blockedDelivery.id))?.status).toBe(
      DeliveryStatus.ACCESS_GRANTED,
    );
    expect(
      blockedRepository
        .listCommandOutbox()
        .some((command) => command.payload.type === 'delivery.finish-result' && !command.payload.data.accepted),
    ).toBe(true);

    const allowedRepository = await workerRepository();
    const allowedProcessor = new WorkerEventProcessor({
      repository: allowedRepository,
      config: workerTestConfig({ Q15_RISK_ACCEPTED: true }),
      logger: silentLogger(),
    });
    const allowedDelivery = await issueDelivery(allowedRepository);
    const verifyAllowed = envelope(
      'otp.verify-request',
      'events/otp/verify-request',
      { otpCode: '123456', inputSource: 'KEYPAD' },
      allowedDelivery.id,
    );
    await allowedProcessor.processMessage(verifyAllowed.topic, verifyAllowed.payload);
    const finish = envelope(
      'delivery.finish-request',
      'events/delivery/finish-request',
      {
        requestId: uuid(),
        weightGrams: 150,
        weightStable: true,
        scaleState: 'READY',
        doorState: 'UNKNOWN',
        actuatorInferredDoorState: 'INFERRED_CLOSED',
        overload: false,
      },
      allowedDelivery.id,
    );
    await allowedProcessor.processMessage(finish.topic, finish.payload);
    const completedAllowed = envelope(
      'delivery.completed',
      'events/delivery/completed',
      {
        requestId: uuid(),
        finalWeightGrams: 150,
        weightStable: true,
        doorState: 'UNKNOWN',
        actuatorInferredDoorState: 'INFERRED_CLOSED',
        lockActuatorState: 'LOCK_COMMAND_APPLIED',
        lockVerified: false,
        completionSource: 'SOLENOID_INFERRED',
      },
      allowedDelivery.id,
    );
    await allowedProcessor.processMessage(completedAllowed.topic, completedAllowed.payload);
    const delivery = await allowedRepository.getDelivery(allowedDelivery.id);
    expect(delivery?.status).toBe(DeliveryStatus.COMPLETED);
    expect(delivery?.completionSource).toBe('SOLENOID_INFERRED');
    expect(delivery?.doorState).toBe('UNKNOWN');
    expect(delivery?.lockVerified).toBe(false);
  });

  it('updates live weight and timestamp from scale.reading events', async () => {
    const repository = await workerRepository();
    const processor = new WorkerEventProcessor({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
    });
    const reading = envelope('scale.reading', 'events/scale/reading', {
      scaleState: 'READY',
      weightGrams: 235,
      stable: true,
      capacityGrams: 20000,
    });
    const result = await processor.processMessage(reading.topic, reading.payload);
    expect(result).toMatchObject({ ok: true, type: 'scale.reading' });
    const device = await repository.findDeviceByCode('spb-001');
    expect(device?.scaleState).toBe('READY');
    expect(device?.lastWeightGrams).toBe(235);
    expect(device?.lastWeightAt).not.toBeNull();
    expect(Number.isNaN(Date.parse(device?.lastWeightAt ?? ''))).toBe(false);
  });

  it('applies calibration results and answers sync requests from backend state', async () => {
    const repository = await workerRepository();
    const processor = new WorkerEventProcessor({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
    });
    const requestId = uuid();
    const calibration = envelope('maintenance.calibration-result', 'events/maintenance/calibration-result', {
      requestId,
      status: 'SUCCESS',
      scaleState: 'READY',
      calibrationFactor: 99.5,
    });
    await processor.processMessage(calibration.topic, calibration.payload);
    const device = await repository.findDeviceByCode('spb-001');
    expect(device?.calibrationFactor).toBe(99.5);

    const sync = envelope('sync.request', 'commands/sync/request', { reason: 'BOOT' });
    await processor.processMessage(sync.topic, sync.payload);
    const commands = repository.listCommandOutbox();
    expect(commands).toHaveLength(1);
    expect(commands[0]?.topic).toBe('smartbox/v1/spb-001/commands/sync/response');
    if (commands[0]?.payload.type === 'sync.response') {
      expect(commands[0].payload.data.activeTransactionId).toBeNull();
    }
  });
});
