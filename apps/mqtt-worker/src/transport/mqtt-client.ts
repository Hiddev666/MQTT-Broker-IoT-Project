import mqtt, { type MqttClient } from 'mqtt';
import type { MqttPublishClient, PublishResult } from '../types.js';

export interface MqttConnectionOptions {
  url: string;
  username?: string;
  password?: string;
  clientId: string;
}

export class MqttTransport implements MqttPublishClient {
  private readonly client: MqttClient;

  constructor(options: MqttConnectionOptions) {
    this.client = mqtt.connect(options.url, {
      username: options.username,
      password: options.password,
      clientId: options.clientId,
      clean: true,
      reconnectPeriod: 1000,
      connectTimeout: 10_000,
      keepalive: 30,
    });
  }

  on(event: 'connect' | 'reconnect' | 'close' | 'offline' | 'error', listener: (...args: unknown[]) => void): void {
    this.client.on(event as never, listener as never);
  }

  subscribe(topics: string[]): void {
    this.client.subscribe(topics, { qos: 1 }, (error) => {
      if (error) throw error;
    });
  }

  onMessage(listener: (topic: string, payload: Buffer) => void): void {
    this.client.on('message', (topic, payload) => listener(topic, payload));
  }

  publish(
    topic: string,
    payload: Buffer | string,
    options: { qos: 0 | 1; retain: boolean },
  ): Promise<PublishResult> {
    return new Promise((resolve, reject) => {
      this.client.publish(topic, payload, { ...options, retain: false }, (error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve({ qos: options.qos });
      });
    });
  }

  end(): void {
    this.client.end(true);
  }
}
