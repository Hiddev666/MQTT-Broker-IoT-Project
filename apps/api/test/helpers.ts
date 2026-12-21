import {
  loadApiConfig,
  MemoryBackendRepository,
  hashPassword,
  type ApiConfig,
} from '../src/index.js';

export function testConfig(overrides: Record<string, unknown> = {}): ApiConfig {
  return loadApiConfig({
    NODE_ENV: 'test',
    SESSION_SECRET: 'test-session-secret-0123456789',
    OTP_HMAC_SECRET: 'test-otp-hmac-secret-0123456789',
    OTP_CIPHER_KEY: 'test-otp-cipher-key-0123456789',
    RATE_LIMIT_ENABLED: false,
    Q15_RISK_ACCEPTED: false,
    ...overrides,
  });
}

export async function testRepository(overrides?: {
  deviceCode?: string;
  calibrationFactor?: number;
}): Promise<MemoryBackendRepository> {
  const repository = new MemoryBackendRepository(overrides);
  await repository.seedOwner('owner@smartbox.local', await hashPassword('owner-pass-123'));
  return repository;
}
