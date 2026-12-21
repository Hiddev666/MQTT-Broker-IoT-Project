import { loadApiConfig, type ApiConfig } from '@smartbox/api';

export interface WorkerConfig extends ApiConfig {
  workerClientId: string;
  outboxPollMs: number;
  outboxBatchSize: number;
  finishResultTtlSeconds: number;
}

export interface WorkerConfigOverrides extends Record<string, unknown> {
  WORKER_CLIENT_ID?: string;
  OUTBOX_POLL_MS?: string | number;
  OUTBOX_BATCH_SIZE?: string | number;
  FINISH_RESULT_TTL_SECONDS?: string | number;
}

export function loadWorkerConfig(
  source: NodeJS.ProcessEnv | WorkerConfigOverrides = process.env,
): WorkerConfig {
  const apiConfig = loadApiConfig(source as NodeJS.ProcessEnv);
  const overrides = source as WorkerConfigOverrides;
  const clientId = overrides.WORKER_CLIENT_ID ?? 'smartbox-worker';
  const pollMs = Number(overrides.OUTBOX_POLL_MS ?? 5000);
  const batchSize = Number(overrides.OUTBOX_BATCH_SIZE ?? 20);
  const finishTtl = Number(overrides.FINISH_RESULT_TTL_SECONDS ?? 30);

  if (!Number.isFinite(pollMs) || pollMs <= 0) {
    throw new Error('OUTBOX_POLL_MS must be a positive number');
  }
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new Error('OUTBOX_BATCH_SIZE must be a positive integer');
  }
  if (!Number.isFinite(finishTtl) || finishTtl <= 0) {
    throw new Error('FINISH_RESULT_TTL_SECONDS must be a positive number');
  }

  return {
    ...apiConfig,
    nodeEnv: apiConfig.nodeEnv,
    mqttClientId: clientId,
    workerClientId: clientId,
    outboxPollMs: pollMs,
    outboxBatchSize: batchSize,
    finishResultTtlSeconds: finishTtl,
  };
}
