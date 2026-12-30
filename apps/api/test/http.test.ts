import { describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  createDeliveryResponseSchema,
  deliveryDtoSchema,
  notificationDtoSchema,
  ActuatorInferredDoorState,
  DeliveryStatus,
} from '@smartbox/contracts';
import { createApiApp } from '../src/app.js';
import { hashOtp, uuid } from '../src/domain/crypto.js';
import { testConfig, testRepository } from './helpers.js';

const OTP_SECRET = 'test-otp-hmac-secret-0123456789';
const CIPHER_KEY = 'test-otp-cipher-key-0123456789';

interface LoggedAgent {
  agent: ReturnType<typeof request.agent>;
  csrfToken: string;
}

async function loginAgent(app: ReturnType<typeof createApiApp>): Promise<LoggedAgent> {
  const agent = request.agent(app);
  const response = await agent
    .post('/api/v1/auth/login')
    .send({ email: 'owner@smartbox.local', password: 'owner-pass-123' })
    .expect(200);
  return { agent, csrfToken: response.body.meta.csrfToken as string };
}

function authenticatedPost(agent: LoggedAgent['agent'], csrfToken: string, path: string) {
  return agent.post(path).set('x-csrf-token', csrfToken);
}

async function markDeviceOnline(
  repository: Awaited<ReturnType<typeof testRepository>>,
  deviceCode = 'spb-001',
): Promise<void> {
  const device = await repository.findDeviceByCode(deviceCode);
  if (!device) throw new Error(`Device ${deviceCode} not found`);
  await repository.updateDeviceState({ deviceId: device.id, receivedAt: new Date().toISOString(), connection: 'online' });
}

describe('Phase 3 API', () => {
  it('exposes liveness and readiness without authentication', async () => {
    const repository = await testRepository();
    const app = createApiApp({
      repository,
      config: testConfig(),
      brokerCheck: async () => true,
    });

    await request(app).get('/healthz').expect(200);
    const ready = await request(app).get('/readyz').expect(200);
    expect(ready.body.data).toMatchObject({ ready: true, database: true, broker: true });
  });

  it('returns 503 from readiness when the broker is unavailable', async () => {
    const repository = await testRepository();
    const app = createApiApp({
      repository,
      config: testConfig(),
      brokerCheck: async () => false,
    });
    const response = await request(app).get('/readyz').expect(503);
    expect(response.body.data.ready).toBe(false);
  });

  it('rejects unauthenticated access and CSRF-missing mutations', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });

    await request(app).get('/api/v1/deliveries').expect(401);
    const logged = await loginAgent(app);
    await logged.agent.post('/api/v1/deliveries').send({ deviceId: 'spb-001' }).expect(403);
  });

  it('rejects invalid credentials and malformed E.164 numbers', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });

    await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'owner@smartbox.local', password: 'wrong-password' })
      .expect(401);

    const logged = await loginAgent(app);
    await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001', courierWhatsappNumber: 'not-a-number' })
      .expect(400);
  });

  it('creates an OTP delivery, encrypts the courier outbox, and never returns OTP in history', async () => {
    const repository = await testRepository();
    const logLines: string[] = [];
    const app = createApiApp({
      repository,
      config: testConfig({
        COURIER_OTP_ENABLED: true,
        OWNER_WHATSAPP_NUMBER: '+6281987654321',
      }),
      brokerCheck: async () => true,
      logger: {
        info: (message, context) => logLines.push(JSON.stringify({ message, context })),
        warn: (message, context) => logLines.push(JSON.stringify({ message, context })),
        error: (message, context) => logLines.push(JSON.stringify({ message, context })),
      },
    });
    const logged = await loginAgent(app);

    const created = await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001', courierWhatsappNumber: '+6281234567890' })
      .expect(201);

    expect(created.body.data.otpCode).toMatch(/^\d{6}$/);
    expect(() => createDeliveryResponseSchema.parse(created.body.data)).not.toThrow();
    expect(created.body.data.deviceId).toBe('spb-001');
    expect(created.body.data.doorState).toBe('UNKNOWN');
    expect(created.body.data.lockVerified).toBe(false);

    const otpCode = created.body.data.otpCode as string;
    const notifications = await logged.agent.get('/api/v1/notifications').expect(200);
    expect(notifications.body.data.items).toHaveLength(1);
    expect(() => notificationDtoSchema.parse(notifications.body.data.items[0])).not.toThrow();
    expect(notifications.body.data.items[0].recipientMasked).not.toContain('6281234567890');

    const rawNotification = repository.listNotificationsRaw()[0];
    expect(rawNotification?.purpose).toBe('OTP_COURIER');
    expect(rawNotification?.ciphertext).not.toContain(otpCode);
    expect(rawNotification?.recipientMasked).not.toContain('6281234567890');

    const history = await logged.agent.get('/api/v1/deliveries').expect(200);
    expect(JSON.stringify(history.body)).not.toContain(otpCode);
    expect(JSON.stringify(repository.listAuditLogs())).not.toContain(otpCode);
    expect(logLines.join('\n')).not.toContain(otpCode);
  });

  it('supports owner manual completion with advisory-only door state', async () => {
    const repository = await testRepository();
    const app = createApiApp({
      repository,
      config: testConfig({ OWNER_WHATSAPP_NUMBER: '+6281987654321' }),
      brokerCheck: async () => true,
    });
    const logged = await loginAgent(app);
    const created = await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);
    const deliveryId = created.body.data.id as string;
    const device = await repository.findDeviceByCode('spb-001');

    const now = new Date();
    await repository.verifyOtp({
      deviceId: device?.id ?? '',
      transactionId: deliveryId,
      verifyCandidate: (id: string) => hashOtp(created.body.data.otpCode, OTP_SECRET, id),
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

    const completed = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      `/api/v1/deliveries/${deliveryId}/manual-complete`,
    )
      .send({ confirmPhysicalVerification: true, reason: 'owner checked package manually' })
      .expect(200);

    expect(completed.body.data.status).toBe(DeliveryStatus.COMPLETED);
    expect(completed.body.data.completionSource).toBe('MANUAL_ADMIN');
    expect(completed.body.data.doorState).toBe('UNKNOWN');
    expect(completed.body.data.lockVerified).toBe(false);
    expect(completed.body.data.actuatorInferredDoorState).toBe('UNKNOWN');

    const notifications = await logged.agent.get('/api/v1/notifications').expect(200);
    expect(notifications.body.data.items).toHaveLength(1);
    expect(notifications.body.data.items[0].purpose).toBe('DELIVERY_RECEIVED');
  });

  it('enqueues calibration commands for the owner and audits them', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const logged = await loginAgent(app);

    const response = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      '/api/v1/devices/spb-001/calibration/tare',
    )
      .send({ confirmBoxEmpty: true })
      .expect(200);

    expect(response.body.data.deviceCode).toBe('spb-001');
    const commands = repository.listCommandOutbox();
    expect(commands).toHaveLength(1);
    expect(commands[0]?.topic).toBe('smartbox/v1/spb-001/commands/maintenance/calibration');
    expect(commands[0]?.payload.type).toBe('maintenance.calibration');
    expect(repository.listAuditLogs().some((entry) => entry.action === 'CALIBRATION_TARE')).toBe(true);
  });

  it('enqueues component testing LOCK/UNLOCK commands for the owner and audits them', async () => {
    const repository = await testRepository();
    await markDeviceOnline(repository);
    const app = createApiApp({
      repository,
      config: testConfig({ ACTUATOR_TEST_VIA_DASHBOARD: true }),
      brokerCheck: async () => true,
    });
    const logged = await loginAgent(app);

    const locked = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      '/api/v1/devices/spb-001/actuator-test',
    )
      .send({ action: 'LOCK', confirmActuatorTest: true, reason: 'uji bench lock' })
      .expect(200);
    expect(locked.body.data.action).toBe('LOCK');
    expect(locked.body.data.device.doorState).toBe('UNKNOWN');
    expect(locked.body.data.device.lockVerified).toBe(false);

    const unlocked = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      '/api/v1/devices/spb-001/actuator-test',
    )
      .send({ action: 'UNLOCK', confirmActuatorTest: true })
      .expect(200);
    expect(unlocked.body.data.action).toBe('UNLOCK');

    const commands = repository.listCommandOutbox();
    expect(commands).toHaveLength(2);
    expect(commands[0]?.topic).toBe('smartbox/v1/spb-001/commands/maintenance/actuator-test');
    expect(commands[0]?.payload.type).toBe('maintenance.actuator-test');
    expect(commands[0]?.qos).toBe(1);
    expect(commands[0]?.retained).toBe(false);
    expect(commands[0]?.payload.data).toMatchObject({ action: 'LOCK', reason: 'uji bench lock' });
    expect(commands[1]?.payload.data).toMatchObject({ action: 'UNLOCK' });
    expect(repository.listAuditLogs().filter((entry) => entry.action === 'ACTUATOR_TEST')).toHaveLength(2);
  });

  it('requires explicit confirmation and the server feature flag for component testing', async () => {
    const repository = await testRepository();
    const disabledApp = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const disabledLogged = await loginAgent(disabledApp);
    const disabledResponse = await authenticatedPost(
      disabledLogged.agent,
      disabledLogged.csrfToken,
      '/api/v1/devices/spb-001/actuator-test',
    )
      .send({ action: 'LOCK', confirmActuatorTest: true })
      .expect(403);
    expect(disabledResponse.body.error.message).toContain('disabled');

    const enabledApp = createApiApp({
      repository,
      config: testConfig({ ACTUATOR_TEST_VIA_DASHBOARD: true }),
      brokerCheck: async () => true,
    });
    const enabledLogged = await loginAgent(enabledApp);
    await authenticatedPost(
      enabledLogged.agent,
      enabledLogged.csrfToken,
      '/api/v1/devices/spb-001/actuator-test',
    )
      .send({ action: 'UNLOCK' })
      .expect(400);
    expect(repository.listCommandOutbox()).toHaveLength(0);
  });

  it('rejects manual completion without the explicit confirmation flag', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const logged = await loginAgent(app);
    const created = await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);

    await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      `/api/v1/deliveries/${created.body.data.id}/manual-complete`,
    )
      .send({ confirmPhysicalVerification: false })
      .expect(400);
  });

  it('cancels an unused OTP once and allows a replacement delivery', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const logged = await loginAgent(app);
    const created = await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);
    const deliveryId = created.body.data.id as string;

    const cancelled = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      `/api/v1/deliveries/${deliveryId}/cancel`,
    ).expect(200);
    expect(cancelled.body.data.status).toBe(DeliveryStatus.CANCELLED);

    const again = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      `/api/v1/deliveries/${deliveryId}/cancel`,
    ).expect(409);
    expect(again.body.error.code).toBe('DELIVERY_NOT_CANCELLABLE');

    await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);
  });

  it('refuses to cancel a delivery after OTP access was granted', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const logged = await loginAgent(app);
    const created = await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);
    const deliveryId = created.body.data.id as string;
    const device = await repository.findDeviceByCode('spb-001');
    const now = new Date();
    const verification = await repository.verifyOtp({
      deviceId: device?.id ?? '',
      transactionId: deliveryId,
      verifyCandidate: (id: string) => hashOtp(created.body.data.otpCode, OTP_SECRET, id),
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
    expect(verification.ok).toBe(true);

    await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      `/api/v1/deliveries/${deliveryId}/cancel`,
    ).expect(409);
  });

  it('rejects dashboard calibration while a delivery is active', async () => {
    const repository = await testRepository();
    const app = createApiApp({ repository, config: testConfig(), brokerCheck: async () => true });
    const logged = await loginAgent(app);
    await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);

    const response = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      '/api/v1/devices/spb-001/calibration/tare',
    )
      .send({ confirmBoxEmpty: true })
      .expect(409);
    expect(response.body.error.code).toBe('DEVICE_BUSY');
    expect(repository.listCommandOutbox()).toHaveLength(0);
  });

  it('rejects component testing while a delivery is active', async () => {
    const repository = await testRepository();
    await markDeviceOnline(repository);
    const app = createApiApp({
      repository,
      config: testConfig({ ACTUATOR_TEST_VIA_DASHBOARD: true }),
      brokerCheck: async () => true,
    });
    const logged = await loginAgent(app);
    await authenticatedPost(logged.agent, logged.csrfToken, '/api/v1/deliveries')
      .send({ deviceId: 'spb-001' })
      .expect(201);

    const response = await authenticatedPost(
      logged.agent,
      logged.csrfToken,
      '/api/v1/devices/spb-001/actuator-test',
    )
      .send({ action: 'UNLOCK', confirmActuatorTest: true })
      .expect(409);
    expect(response.body.error.code).toBe('DEVICE_BUSY');
    expect(repository.listCommandOutbox()).toHaveLength(0);
  });
});
