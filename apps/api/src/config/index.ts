import { z } from 'zod';

const booleanValue = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return value;
}, z.boolean());

const numberValue = z.preprocess((value) => {
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return value;
}, z.number().finite());

const listValue = z.preprocess((value) => {
  if (typeof value !== 'string') return value;
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}, z.array(z.string().min(1)));

const apiConfigSchema = z.object({
  nodeEnv: z.enum(['development', 'test', 'production']).default('development'),
  port: numberValue.default(3000),
  databaseUrl: z.string().min(1).default('postgresql://smartbox:CHANGE_ME@postgres:5432/smartbox'),
  sessionSecret: z.string().min(16).default('development-session-secret-change-me'),
  otpHmacSecret: z.string().min(16).default('development-otp-hmac-secret-change-me'),
  otpCipherKey: z.string().min(16).default('development-otp-cipher-key-change-me'),
  ownerWhatsappNumber: z.string().min(1).optional(),
  corsOrigins: listValue.default([]),
  trustProxy: numberValue.default(1),
  rateLimitEnabled: booleanValue.default(true),
  otpTtlSeconds: numberValue.default(300),
  otpMaxAttempts: numberValue.default(5),
  otpLockoutSeconds: numberValue.default(60),
  unlockWindowSeconds: numberValue.default(20),
  minPackageWeightGrams: numberValue.default(20),
  scaleCapacityGrams: numberValue.default(20000),
  calibrationFactor: numberValue.default(100.085),
  q15RiskAccepted: booleanValue.default(false),
  doorStateSource: z.enum(['SOLENOID_INFERRED']).default('SOLENOID_INFERRED'),
  courierOtpEnabled: booleanValue.default(true),
  calibrationViaDashboard: booleanValue.default(true),
  actuatorTestViaDashboard: booleanValue.default(false),
  flybackInstalled: booleanValue.default(false),
  mqttWsPath: z.string().min(1).default('/'),
  mqttUrl: z.string().min(1).default('mqtt://mosquitto:1883'),
  mqttUsername: z.string().min(1).default('smartbox-backend'),
  mqttPassword: z.string().min(1).default('CHANGE_ME'),
  mqttClientId: z.string().min(1).default('smartbox-api-health'),
  brokerCheckTimeoutMs: numberValue.default(2500),
  outboxRetryBaseMs: numberValue.default(1000),
  outboxMaxAttempts: numberValue.default(5),
});

export type ApiConfig = z.infer<typeof apiConfigSchema>;

export type ApiConfigOverrides = Partial<ApiConfig> & {
  NODE_ENV?: string;
  PORT?: string | number;
  DATABASE_URL?: string;
  SESSION_SECRET?: string;
  OTP_HMAC_SECRET?: string;
  OTP_CIPHER_KEY?: string;
  OWNER_WHATSAPP_NUMBER?: string;
  CORS_ORIGINS?: string | string[];
  TRUST_PROXY?: string | number;
  RATE_LIMIT_ENABLED?: string | boolean;
  OTP_TTL_SECONDS?: string | number;
  OTP_MAX_ATTEMPTS?: string | number;
  OTP_LOCKOUT_SECONDS?: string | number;
  UNLOCK_WINDOW_SEC?: string | number;
  MIN_PACKAGE_WEIGHT_G?: string | number;
  SCALE_CAPACITY_G?: string | number;
  HX711_CALIBRATION_FACTOR?: string | number;
  Q15_RISK_ACCEPTED?: string | boolean;
  DOOR_STATE_SOURCE?: 'SOLENOID_INFERRED';
  COURIER_OTP_ENABLED?: string | boolean;
  CALIBRATION_VIA_DASHBOARD?: string | boolean;
  ACTUATOR_TEST_VIA_DASHBOARD?: string | boolean;
  FLYBACK_INSTALLED?: string | boolean;
  MQTT_WS_PATH?: string;
  MQTT_URL?: string;
  MQTT_USERNAME?: string;
  MQTT_PASSWORD?: string;
  MQTT_CLIENT_ID?: string;
  BROKER_CHECK_TIMEOUT_MS?: string | number;
  OUTBOX_RETRY_BASE_MS?: string | number;
  OUTBOX_MAX_ATTEMPTS?: string | number;
};

function envToConfig(env: NodeJS.ProcessEnv): Record<string, unknown> {
  return {
    nodeEnv: env.NODE_ENV,
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    sessionSecret: env.SESSION_SECRET,
    otpHmacSecret: env.OTP_HMAC_SECRET,
    otpCipherKey: env.OTP_CIPHER_KEY,
    ownerWhatsappNumber: env.OWNER_WHATSAPP_NUMBER,
    corsOrigins: env.CORS_ORIGINS,
    trustProxy: env.TRUST_PROXY,
    rateLimitEnabled: env.RATE_LIMIT_ENABLED,
    otpTtlSeconds: env.OTP_TTL_SECONDS,
    otpMaxAttempts: env.OTP_MAX_ATTEMPTS,
    otpLockoutSeconds: env.OTP_LOCKOUT_SECONDS,
    unlockWindowSeconds: env.UNLOCK_WINDOW_SEC,
    minPackageWeightGrams: env.MIN_PACKAGE_WEIGHT_G,
    scaleCapacityGrams: env.SCALE_CAPACITY_G,
    calibrationFactor: env.HX711_CALIBRATION_FACTOR,
    q15RiskAccepted: env.Q15_RISK_ACCEPTED,
    doorStateSource: env.DOOR_STATE_SOURCE,
    courierOtpEnabled: env.COURIER_OTP_ENABLED,
    calibrationViaDashboard: env.CALIBRATION_VIA_DASHBOARD,
    actuatorTestViaDashboard: env.ACTUATOR_TEST_VIA_DASHBOARD,
    flybackInstalled: env.FLYBACK_INSTALLED,
    mqttWsPath: env.MQTT_WS_PATH,
    mqttUrl: env.MQTT_URL,
    mqttUsername: env.MQTT_USERNAME,
    mqttPassword: env.MQTT_PASSWORD,
    mqttClientId: env.MQTT_CLIENT_ID,
    brokerCheckTimeoutMs: env.BROKER_CHECK_TIMEOUT_MS,
    outboxRetryBaseMs: env.OUTBOX_RETRY_BASE_MS,
    outboxMaxAttempts: env.OUTBOX_MAX_ATTEMPTS,
  };
}

export function loadApiConfig(
  source: NodeJS.ProcessEnv | ApiConfigOverrides = process.env,
): ApiConfig {
  const fromEnv = envToConfig(source as NodeJS.ProcessEnv);
  const fromOverrides = source as Record<string, unknown>;
  const merged: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(fromEnv)) {
    if (value !== undefined) merged[key] = value;
  }
  for (const [key, value] of Object.entries(fromOverrides)) {
    if (key in fromEnv && value !== undefined) merged[key] = value;
  }

  const config = apiConfigSchema.parse(merged);
  assertProductionSecrets(config);
  return config;
}

function assertProductionSecrets(config: ApiConfig): void {
  if (config.nodeEnv !== 'production') return;

  for (const [name, value] of Object.entries({
    SESSION_SECRET: config.sessionSecret,
    OTP_HMAC_SECRET: config.otpHmacSecret,
    OTP_CIPHER_KEY: config.otpCipherKey,
    MQTT_PASSWORD: config.mqttPassword,
  })) {
    if (value.startsWith('development-') || value === 'CHANGE_ME' || value.startsWith('CHANGE_ME')) {
      throw new Error(`${name} must be replaced with a real secret in production`);
    }
  }
}
