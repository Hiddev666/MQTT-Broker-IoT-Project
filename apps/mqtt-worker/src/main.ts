import { createLogger, PrismaBackendRepository } from '@smartbox/api';
import { loadWorkerConfig } from './config.js';
import { WorkerEventProcessor } from './handlers/event-processor.js';
import { CommandOutboxPublisher } from './outbox/publisher.js';
import { MqttTransport } from './transport/mqtt-client.js';

const config = loadWorkerConfig();
const logger = createLogger('mqtt-worker');
const repository = new PrismaBackendRepository(config.databaseUrl);
const processor = new WorkerEventProcessor({ repository, config, logger });
const transport = new MqttTransport({
  url: config.mqttUrl,
  username: config.mqttUsername,
  password: config.mqttPassword,
  clientId: config.workerClientId,
});
const publisher = new CommandOutboxPublisher({ repository, config, logger, client: transport });

const subscriptions = ['smartbox/v1/+/events/#', 'smartbox/v1/+/commands/sync/request'];
let messageChain: Promise<void> = Promise.resolve();

transport.on('connect', () => {
  logger.info('worker.mqtt_connected', { clientId: config.workerClientId });
  transport.subscribe(subscriptions);
  publisher.start();
});

transport.on('reconnect', () => {
  logger.warn('worker.mqtt_reconnecting', { clientId: config.workerClientId });
  publisher.stop();
});

transport.on('close', () => {
  publisher.stop();
  logger.warn('worker.mqtt_closed', { clientId: config.workerClientId });
});

transport.on('offline', () => {
  publisher.stop();
  logger.warn('worker.mqtt_offline', { clientId: config.workerClientId });
});

transport.on('error', (error) => {
  logger.error('worker.mqtt_error', {
    error: error instanceof Error ? error.message : 'unknown',
  });
});

transport.onMessage((topic, payload) => {
  messageChain = messageChain
    .then(async () => {
      const result = await processor.processMessage(topic, payload);
      if (!result.ok) {
        logger.warn('worker.event_ignored', { topic, reason: result.reason });
      }
    })
    .catch((error: unknown) => {
      logger.error('worker.event_handler_failed', {
        topic,
        error: error instanceof Error ? error.message : 'unknown',
      });
    });
});

function shutdown(signal: string): void {
  logger.info('worker.shutdown', { signal });
  publisher.stop();
  transport.end();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
