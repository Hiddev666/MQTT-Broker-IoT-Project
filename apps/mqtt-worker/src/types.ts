import type { BackendRepository, Logger } from '@smartbox/api';
import type { CommandOutboxRecord } from '@smartbox/api';
import type { WorkerConfig } from './config.js';

export type PublishResult = { qos: 0 | 1 };

export interface MqttPublishClient {
  publish(
    topic: string,
    payload: Buffer | string,
    options: { qos: 0 | 1; retain: boolean },
  ): Promise<PublishResult>;
}

export interface OutboxPublisherOptions {
  repository: BackendRepository;
  config: WorkerConfig;
  logger: Logger;
  client: MqttPublishClient;
}

export interface WorkerServices {
  repository: BackendRepository;
  config: WorkerConfig;
  logger: Logger;
}

export type EventProcessingResult =
  | { ok: true; duplicate: boolean; type: string; deliveryId?: string | null }
  | { ok: false; reason: string; type?: string };
