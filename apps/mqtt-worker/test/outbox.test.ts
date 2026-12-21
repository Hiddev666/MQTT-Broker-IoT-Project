import { describe, expect, it } from 'vitest';
import {
  MemoryBackendRepository,
  uuid,
  type CommandOutboxRecord,
} from '@smartbox/api';
import { AuditAction, SCHEMA_VERSION } from '@smartbox/contracts';
import { CommandOutboxPublisher } from '../src/outbox/publisher.js';
import type { MqttPublishClient } from '../src/types.js';
import { silentLogger, workerRepository, workerTestConfig } from './helpers.js';

function fakeClient(handler: (command: CommandOutboxRecord) => Promise<void> | void): MqttPublishClient {
  return {
    publish: async (topic, payload, options) => {
      const command = JSON.parse(String(payload)) as CommandOutboxRecord['payload'];
      await handler({ payload: command, topic, qos: options.qos } as unknown as CommandOutboxRecord);
      return { qos: options.qos };
    },
  };
}

async function enqueueCalibration(repository: MemoryBackendRepository) {
  const now = new Date();
  await repository.seedOwner('owner@smartbox.local', 'unused-hash');
  return repository.enqueueCalibrationCommand({
    deviceId: (await repository.findDeviceByCode('spb-001'))?.id ?? '',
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
}

describe('CommandOutboxPublisher', () => {
  it('publishes pending commands with QoS 1 and non-retained delivery', async () => {
    const repository = await workerRepository();
    await enqueueCalibration(repository);
    const published: Array<{ topic: string; payload: unknown; options: unknown }> = [];
    const publisher = new CommandOutboxPublisher({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
      client: {
        publish: async (topic, payload, options) => {
          published.push({ topic, payload: JSON.parse(String(payload)), options });
          return { qos: options.qos };
        },
      },
    });

    expect(await publisher.tick()).toBe(1);
    expect(published).toHaveLength(1);
    expect(published[0]?.topic).toBe('smartbox/v1/spb-001/commands/maintenance/calibration');
    expect(published[0]?.options).toEqual({ qos: 1, retain: false });
    expect(repository.listCommandOutbox()[0]?.status).toBe('SENT');
  });

  it('retries failures up to the configured limit and then expires the command', async () => {
    const repository = await workerRepository();
    await enqueueCalibration(repository);
    const publisher = new CommandOutboxPublisher({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
      client: fakeClient(() => {
        throw new Error('broker offline');
      }),
    });
    const start = Date.now();

    for (let attempt = 0; attempt < 5; attempt += 1) {
      await publisher.tick(new Date(start + attempt * 1000));
    }

    const command = repository.listCommandOutbox()[0];
    expect(command?.attempts).toBe(5);
    expect(command?.status).toBe('EXPIRED');
    expect(command?.lastError).toContain('broker offline');
    expect(await repository.getMetric('failedPublishCount')).toBe(5);
  });

  it('expires stale commands without publishing them', async () => {
    const repository = await workerRepository();
    const now = new Date();
    await repository.enqueueCommand({
      command: {
        schemaVersion: SCHEMA_VERSION,
        messageId: uuid(),
        deviceId: 'spb-001',
        transactionId: null,
        sentAt: now.toISOString(),
        type: 'access.grant',
        commandId: uuid(),
        expiresAt: now.toISOString(),
        data: {
          action: 'UNLOCK',
          grantedAt: now.toISOString(),
          graceSeconds: 20,
        },
      },
      deviceId: (await repository.findDeviceByCode('spb-001'))?.id ?? '',
      deliveryId: null,
      requestId: null,
      expiresAt: now.toISOString(),
      now: now.toISOString(),
    });
    let published = 0;
    const publisher = new CommandOutboxPublisher({
      repository,
      config: workerTestConfig(),
      logger: silentLogger(),
      client: fakeClient(() => {
        published += 1;
      }),
    });

    await publisher.tick(new Date(now.getTime() + 1000));
    expect(published).toBe(0);
    expect(repository.listCommandOutbox()[0]?.status).toBe('EXPIRED');
  });
});
