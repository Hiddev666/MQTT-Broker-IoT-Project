import { parseMqttCommand, type MqttCommand } from '@smartbox/contracts';
import type { BackendRepository } from '../types.js';

export class CommandService {
  constructor(private readonly repository: BackendRepository) {}

  async enqueue(input: {
    command: MqttCommand;
    deviceId: string;
    deliveryId: string | null;
    requestId: string | null;
    expiresAt: string;
    now: string;
  }) {
    return this.repository.enqueueCommand({
      ...input,
      command: parseMqttCommand(input.command),
    });
  }

  async activeDeliveryId(deviceId: string): Promise<string | null> {
    return this.repository.getActiveDeliveryIdForDevice(deviceId);
  }
}
