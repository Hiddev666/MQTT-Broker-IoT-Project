import { z } from 'zod';

export const MQTT_TOPIC_PREFIX = 'smartbox/v1';

export const topicSuffixes = [
  'events/otp/verify-request',
  'commands/access/grant',
  'commands/access/reject',
  'events/access/ack',
  'events/door/state',
  'events/actuator/inferred-state',
  'events/scale/reading',
  'events/delivery/finish-request',
  'commands/delivery/finish-result',
  'events/delivery/completed',
  'events/device/health',
  'commands/sync/request',
  'commands/sync/response',
  'commands/maintenance/calibration',
  'commands/maintenance/actuator-test',
  'events/maintenance/calibration-result',
  'status',
] as const;

export type TopicSuffix = (typeof topicSuffixes)[number];

export type TopicDirection =
  | 'device-to-backend'
  | 'backend-to-device'
  | 'device-status';

export interface TopicMetadata {
  readonly qos: 0 | 1;
  readonly retained: boolean;
  readonly direction: TopicDirection;
}

export const topicSuffixSchema = z.enum(topicSuffixes);

export const deviceIdSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'deviceId must be lowercase alphanumeric with optional hyphens');

export const TOPIC_METADATA: Readonly<Record<TopicSuffix, TopicMetadata>> = {
  'events/otp/verify-request': { qos: 1, retained: false, direction: 'device-to-backend' },
  'commands/access/grant': { qos: 1, retained: false, direction: 'backend-to-device' },
  'commands/access/reject': { qos: 1, retained: false, direction: 'backend-to-device' },
  'events/access/ack': { qos: 1, retained: false, direction: 'device-to-backend' },
  'events/door/state': { qos: 1, retained: false, direction: 'device-to-backend' },
  'events/actuator/inferred-state': { qos: 1, retained: false, direction: 'device-to-backend' },
  'events/scale/reading': { qos: 0, retained: false, direction: 'device-to-backend' },
  'events/delivery/finish-request': { qos: 1, retained: false, direction: 'device-to-backend' },
  'commands/delivery/finish-result': { qos: 1, retained: false, direction: 'backend-to-device' },
  'events/delivery/completed': { qos: 1, retained: false, direction: 'device-to-backend' },
  'events/device/health': { qos: 0, retained: false, direction: 'device-to-backend' },
  'commands/sync/request': { qos: 1, retained: false, direction: 'device-to-backend' },
  'commands/sync/response': { qos: 1, retained: false, direction: 'backend-to-device' },
  'commands/maintenance/calibration': { qos: 1, retained: false, direction: 'backend-to-device' },
  'commands/maintenance/actuator-test': { qos: 1, retained: false, direction: 'backend-to-device' },
  'events/maintenance/calibration-result': { qos: 1, retained: false, direction: 'device-to-backend' },
  status: { qos: 1, retained: true, direction: 'device-status' },
};

export function deviceTopic(deviceId: string, suffix: TopicSuffix): string {
  const parsedDeviceId = deviceIdSchema.parse(deviceId);
  topicSuffixSchema.parse(suffix);
  return `${MQTT_TOPIC_PREFIX}/${parsedDeviceId}/${suffix}`;
}

export function parseDeviceTopic(topic: string): { deviceId: string; suffix: TopicSuffix } {
  const prefix = `${MQTT_TOPIC_PREFIX}/`;
  if (!topic.startsWith(prefix)) {
    throw new Error(`Invalid Smart Package Box topic prefix: ${topic}`);
  }

  const remainder = topic.slice(prefix.length);
  const separatorIndex = remainder.indexOf('/');
  if (separatorIndex <= 0) {
    throw new Error(`Topic is missing deviceId or suffix: ${topic}`);
  }

  const deviceId = remainder.slice(0, separatorIndex);
  const suffix = remainder.slice(separatorIndex + 1);

  return {
    deviceId: deviceIdSchema.parse(deviceId),
    suffix: topicSuffixSchema.parse(suffix),
  };
}

export function topicMetadata(topic: string): TopicMetadata {
  const { suffix } = parseDeviceTopic(topic);
  return TOPIC_METADATA[suffix];
}

export function isCommandTopicSuffix(suffix: TopicSuffix): boolean {
  return TOPIC_METADATA[suffix].direction === 'backend-to-device' || suffix === 'commands/sync/request';
}
