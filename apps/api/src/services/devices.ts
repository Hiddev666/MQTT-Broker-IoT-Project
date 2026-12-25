import {
  AuditAction,
  ActuatorInferredDoorState,
  CommandAction,
  DoorState,
  ScaleState,
  deviceIdSchema,
} from '@smartbox/contracts';
import type { ApiConfig } from '../config/index.js';
import { uuid } from '../domain/crypto.js';
import { Errors } from '../errors.js';
import type { BackendRepository, DeviceRecord } from '../types.js';
import type { AuthenticatedPrincipal } from './auth.js';

const CALIBRATION_EXPIRY_MS = 30_000;
const ACTUATOR_TEST_EXPIRY_MS = 15_000;

export interface ActuatorTestResponse {
  device: DeviceDto;
  commandId: string;
  requestId: string;
  action: 'LOCK' | 'UNLOCK';
  expiresAt: string;
  safetyNote: string;
}

export interface DeviceDto {
  id: string;
  deviceCode: string;
  active: boolean;
  connection: 'online' | 'offline';
  deviceState: DeviceRecord['deviceState'];
  doorState: DoorState;
  actuatorInferredDoorState: ActuatorInferredDoorState;
  actuatorInferredDoorStateLabel: string;
  scaleState: ScaleState;
  lastWeightGrams: number | null;
  lastWeightAt: string | null;
  lockVerified: false;
  calibrationFactor: number;
  firmwareVersion: string | null;
  lastHealthAt: string | null;
}

export function inferredStateLabel(state: ActuatorInferredDoorState): string {
  if (state === ActuatorInferredDoorState.UNKNOWN) return 'status solenoid tidak diketahui';
  const position = state === ActuatorInferredDoorState.INFERRED_OPEN ? 'terbuka' : 'tertutup';
  return `diperkirakan ${position} dari status solenoid (tanpa sensor)`;
}

export function toDeviceDto(device: DeviceRecord): DeviceDto {
  return {
    id: device.id,
    deviceCode: device.deviceCode,
    active: device.active,
    connection: device.connection,
    deviceState: device.deviceState,
    doorState: DoorState.UNKNOWN,
    actuatorInferredDoorState: device.actuatorInferredDoorState,
    actuatorInferredDoorStateLabel: inferredStateLabel(device.actuatorInferredDoorState),
    scaleState: device.scaleState,
    lastWeightGrams: device.lastWeightGrams,
    lastWeightAt: device.lastWeightAt,
    lockVerified: false,
    calibrationFactor: device.calibrationFactor,
    firmwareVersion: device.firmwareVersion,
    lastHealthAt: device.lastHealthAt,
  };
}

export class DeviceService {
  constructor(
    private readonly repository: BackendRepository,
    private readonly config: ApiConfig,
  ) {}

  async resolve(idOrCode: string): Promise<DeviceRecord> {
    deviceIdSchema.parse(idOrCode);
    const device = (await this.repository.findDeviceByCode(idOrCode)) ?? (await this.repository.findDeviceById(idOrCode));
    if (!device) throw Errors.notFound('Device not found');
    return device;
  }

  async list(): Promise<DeviceDto[]> {
    const devices = await this.repository.listDevices();
    return devices.map(toDeviceDto);
  }

  async get(idOrCode: string): Promise<DeviceDto> {
    return toDeviceDto(await this.resolve(idOrCode));
  }

  private assertCalibrationAllowed(): void {
    if (!this.config.calibrationViaDashboard) {
      throw Errors.forbidden('Dashboard calibration is disabled');
    }
  }

  private assertActuatorTestAllowed(): void {
    if (!this.config.actuatorTestViaDashboard) {
      throw Errors.forbidden('Dashboard actuator test is disabled');
    }
  }

  async tare(principal: AuthenticatedPrincipal, idOrCode: string): Promise<DeviceDto> {
    this.assertCalibrationAllowed();
    const device = await this.resolve(idOrCode);
    const requestId = uuid();
    const now = new Date();
    await this.repository.enqueueCalibrationCommand({
      deviceId: device.id,
      requestId,
      commandId: uuid(),
      messageId: uuid(),
      action: CommandAction.TARE,
      calibrationFactor: null,
      expiresAt: new Date(now.getTime() + CALIBRATION_EXPIRY_MS).toISOString(),
      now: now.toISOString(),
      actorUserId: principal.user.id,
      audit: {
        action: AuditAction.CALIBRATION_TARE,
        details: { deviceCode: device.deviceCode, requestId, scaleState: device.scaleState },
      },
    });
    return this.get(device.deviceCode);
  }

  async setFactor(
    principal: AuthenticatedPrincipal,
    idOrCode: string,
    calibrationFactor: number,
  ): Promise<DeviceDto> {
    this.assertCalibrationAllowed();
    if (calibrationFactor <= 0) throw Errors.badRequest('calibrationFactor must be positive');
    const device = await this.resolve(idOrCode);
    const requestId = uuid();
    const now = new Date();
    await this.repository.enqueueCalibrationCommand({
      deviceId: device.id,
      requestId,
      commandId: uuid(),
      messageId: uuid(),
      action: CommandAction.SET_CALIBRATION_FACTOR,
      calibrationFactor,
      expiresAt: new Date(now.getTime() + CALIBRATION_EXPIRY_MS).toISOString(),
      now: now.toISOString(),
      actorUserId: principal.user.id,
      audit: {
        action: AuditAction.CALIBRATION_FACTOR,
        details: { deviceCode: device.deviceCode, requestId, calibrationFactor },
      },
    });
    return this.get(device.deviceCode);
  }

  async testActuator(
    principal: AuthenticatedPrincipal,
    idOrCode: string,
    action: 'LOCK' | 'UNLOCK',
    reason: string | null,
  ): Promise<ActuatorTestResponse> {
    this.assertActuatorTestAllowed();
    const device = await this.resolve(idOrCode);
    const requestId = uuid();
    const commandId = uuid();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ACTUATOR_TEST_EXPIRY_MS).toISOString();
    const command = await this.repository.enqueueActuatorTestCommand({
      deviceId: device.id,
      requestId,
      commandId,
      messageId: uuid(),
      action,
      reason,
      expiresAt,
      now: now.toISOString(),
      actorUserId: principal.user.id,
      audit: {
        action: AuditAction.ACTUATOR_TEST,
        details: {
          deviceCode: device.deviceCode,
          requestId,
          commandId,
          action,
          ...(reason ? { reason } : {}),
          doorState: DoorState.UNKNOWN,
          lockVerified: false,
          inferredOnly: true,
        },
      },
    });
    return {
      device: toDeviceDto(device),
      commandId: command.commandId,
      requestId,
      action,
      expiresAt,
      safetyNote:
        'Perintah bersifat non-retained (QoS 1) dan berlaku 15 detik. Tanpa sensor reed switch, doorState tetap UNKNOWN dan lockVerified=false; verifikasi posisi solenoid secara fisik.',
    };
  }
}
