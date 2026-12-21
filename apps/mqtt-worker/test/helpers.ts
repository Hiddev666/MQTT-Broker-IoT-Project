import { MemoryBackendRepository, hashPassword } from '@smartbox/api';
import { loadWorkerConfig, type WorkerConfig } from '../src/config.js';

export function workerTestConfig(overrides: Record<string, unknown> = {}): WorkerConfig {
  return loadWorkerConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789',
    OTP_HMAC_SECRET: 'test-otp-hmac-secret-0123456789',
    OTP_CIPHER_KEY: 'test-otp-cipher-key-0123456789',
    RATE_LIMIT_ENABLED: false,
    WORKER_CLIENT_ID: 'test-worker',
    OUTBOX_POLL_MS: 50,
    OUTBOX_BATCH_SIZE: 10,
    FINISH_RESULT_TTL_SECONDS: 30,
    ...overrides,
  } as Record<string, unknown>);
}

export async function workerRepository(): Promise<MemoryBackendRepository> {
  const repository = new MemoryBackendRepository();
  await repository.seedOwner('owner@smartbox.local', await hashPassword('owner-pass-123'));
  return repository;
}

export function silentLogger() {
  return {
    info: () => undefined,
    warn: () => undefined,
    error: () => undefined,
  };
}
