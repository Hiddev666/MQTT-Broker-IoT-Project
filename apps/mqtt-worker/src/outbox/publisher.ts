import type { CommandOutboxRecord } from '@smartbox/api';
import type { MqttPublishClient, OutboxPublisherOptions } from '../types.js';

export class CommandOutboxPublisher {
  private readonly repository: OutboxPublisherOptions['repository'];
  private readonly config: OutboxPublisherOptions['config'];
  private readonly logger: OutboxPublisherOptions['logger'];
  private readonly client: MqttPublishClient;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(options: OutboxPublisherOptions) {
    this.repository = options.repository;
    this.config = options.config;
    this.logger = options.logger;
    this.client = options.client;
  }

  async tick(now: Date = new Date()): Promise<number> {
    const timestamp = now.toISOString();
    await this.repository.expireStaleCommands(timestamp);
    const commands = await this.repository.listPendingCommands(this.config.outboxBatchSize, timestamp);

    for (const command of commands) {
      await this.publishOne(command, timestamp);
    }
    return commands.length;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.tick().catch((error: unknown) => {
        this.logger.error('worker.outbox_tick_failed', {
          error: error instanceof Error ? error.message : 'unknown',
        });
      });
    }, this.config.outboxPollMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (!this.timer) return;
    clearInterval(this.timer);
    this.timer = null;
  }

  private async publishOne(command: CommandOutboxRecord, timestamp: string): Promise<void> {
    if (Date.parse(command.expiresAt) <= Date.parse(timestamp)) {
      await this.repository.markCommandExpired(command.commandId, 'COMMAND_EXPIRED', timestamp);
      return;
    }

    try {
      await this.client.publish(command.topic, JSON.stringify(command.payload), {
        qos: command.qos,
        retain: false,
      });
      await this.repository.markCommandSent(command.commandId, timestamp);
      this.logger.info('worker.command_published', {
        commandId: command.commandId,
        deviceId: command.deviceId,
        topic: command.topic,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'publish failed';
      if (command.attempts >= this.config.outboxMaxAttempts) {
        await this.repository.markCommandExpired(command.commandId, message, timestamp);
      } else {
        await this.repository.markCommandFailed(
          command.commandId,
          message,
          timestamp,
          this.config.outboxRetryBaseMs * 2 ** Math.max(0, command.attempts - 1),
        );
      }
      this.logger.warn('worker.command_publish_failed', {
        commandId: command.commandId,
        deviceId: command.deviceId,
        attempts: command.attempts,
        error: message,
      });
    }
  }
}
