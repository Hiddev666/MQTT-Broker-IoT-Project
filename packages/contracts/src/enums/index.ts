export const doorStates = ['OPEN', 'CLOSED', 'UNKNOWN'] as const;
export type DoorState = (typeof doorStates)[number];
export const DoorState = {
  OPEN: 'OPEN',
  CLOSED: 'CLOSED',
  UNKNOWN: 'UNKNOWN',
} as const;

export const actuatorInferredDoorStates = ['INFERRED_OPEN', 'INFERRED_CLOSED', 'UNKNOWN'] as const;
export type ActuatorInferredDoorState = (typeof actuatorInferredDoorStates)[number];
export const ActuatorInferredDoorState = {
  INFERRED_OPEN: 'INFERRED_OPEN',
  INFERRED_CLOSED: 'INFERRED_CLOSED',
  UNKNOWN: 'UNKNOWN',
} as const;

export const scaleStates = ['READY', 'UNSTABLE', 'FAULT', 'OVERLOAD', 'UNKNOWN'] as const;
export type ScaleState = (typeof scaleStates)[number];
export const ScaleState = {
  READY: 'READY',
  UNSTABLE: 'UNSTABLE',
  FAULT: 'FAULT',
  OVERLOAD: 'OVERLOAD',
  UNKNOWN: 'UNKNOWN',
} as const;

export const actuatorCommandStates = [
  'UNLOCK_COMMAND_APPLIED',
  'LOCK_COMMAND_APPLIED',
  'UNKNOWN',
  'FAULT',
] as const;
export type ActuatorCommandState = (typeof actuatorCommandStates)[number];
export const ActuatorCommandState = {
  UNLOCK_COMMAND_APPLIED: 'UNLOCK_COMMAND_APPLIED',
  LOCK_COMMAND_APPLIED: 'LOCK_COMMAND_APPLIED',
  UNKNOWN: 'UNKNOWN',
  FAULT: 'FAULT',
} as const;

export const lockVerifications = ['VERIFIED', 'UNVERIFIED'] as const;
export type LockVerification = (typeof lockVerifications)[number];
export const LockVerification = {
  VERIFIED: 'VERIFIED',
  UNVERIFIED: 'UNVERIFIED',
} as const;

export const accessRejectReasons = [
  'INVALID_OTP',
  'EXPIRED_OTP',
  'OTP_ALREADY_USED',
  'OTP_LOCKED_OUT',
  'NO_ACTIVE_TRANSACTION',
  'DEVICE_NOT_READY',
  'TRANSACTION_MISMATCH',
  'INTERNAL_ERROR',
] as const;
export type AccessRejectReason = (typeof accessRejectReasons)[number];
export const AccessRejectReason = {
  INVALID_OTP: 'INVALID_OTP',
  EXPIRED_OTP: 'EXPIRED_OTP',
  OTP_ALREADY_USED: 'OTP_ALREADY_USED',
  OTP_LOCKED_OUT: 'OTP_LOCKED_OUT',
  NO_ACTIVE_TRANSACTION: 'NO_ACTIVE_TRANSACTION',
  DEVICE_NOT_READY: 'DEVICE_NOT_READY',
  TRANSACTION_MISMATCH: 'TRANSACTION_MISMATCH',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export const deliveryStatuses = [
  'OTP_ISSUED',
  'ACCESS_GRANTED',
  'DOOR_OPEN',
  'FINISH_REQUESTED',
  'WAITING_DOOR_CLOSE',
  'LOCKING',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
  'LOCKED_OUT',
  'ACCESS_TIMEOUT',
  'LOCK_FAILED',
  'FAILED',
] as const;
export type DeliveryStatus = (typeof deliveryStatuses)[number];
export const DeliveryStatus = {
  OTP_ISSUED: 'OTP_ISSUED',
  ACCESS_GRANTED: 'ACCESS_GRANTED',
  DOOR_OPEN: 'DOOR_OPEN',
  FINISH_REQUESTED: 'FINISH_REQUESTED',
  WAITING_DOOR_CLOSE: 'WAITING_DOOR_CLOSE',
  LOCKING: 'LOCKING',
  COMPLETED: 'COMPLETED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
  LOCKED_OUT: 'LOCKED_OUT',
  ACCESS_TIMEOUT: 'ACCESS_TIMEOUT',
  LOCK_FAILED: 'LOCK_FAILED',
  FAILED: 'FAILED',
} as const;

export const terminalDeliveryStatuses = ['COMPLETED', 'EXPIRED', 'CANCELLED', 'FAILED'] as const;
export type TerminalDeliveryStatus = (typeof terminalDeliveryStatuses)[number];

export const notificationPurposes = ['OTP_COURIER', 'DELIVERY_RECEIVED'] as const;
export type NotificationPurpose = (typeof notificationPurposes)[number];
export const NotificationPurpose = {
  OTP_COURIER: 'OTP_COURIER',
  DELIVERY_RECEIVED: 'DELIVERY_RECEIVED',
} as const;

export const notificationStatuses = ['PENDING', 'PROCESSING', 'SENT', 'FAILED', 'RETRY'] as const;
export type NotificationStatus = (typeof notificationStatuses)[number];
export const NotificationStatus = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  SENT: 'SENT',
  FAILED: 'FAILED',
  RETRY: 'RETRY',
} as const;

export const completionSources = ['DEVICE_EVENT', 'MANUAL_ADMIN', 'SOLENOID_INFERRED'] as const;
export type CompletionSource = (typeof completionSources)[number];
export const CompletionSource = {
  DEVICE_EVENT: 'DEVICE_EVENT',
  MANUAL_ADMIN: 'MANUAL_ADMIN',
  SOLENOID_INFERRED: 'SOLENOID_INFERRED',
} as const;

export const baileysStatuses = [
  'CONNECTED',
  'DISCONNECTED',
  'PAIRING_REQUIRED',
  'RECONNECTING',
] as const;
export type BaileysStatus = (typeof baileysStatuses)[number];
export const BaileysStatus = {
  CONNECTED: 'CONNECTED',
  DISCONNECTED: 'DISCONNECTED',
  PAIRING_REQUIRED: 'PAIRING_REQUIRED',
  RECONNECTING: 'RECONNECTING',
} as const;

export const deviceStates = [
  'BOOT_SAFE',
  'CONNECTING',
  'IDLE_LOCKED',
  'OFFLINE_LOCKED',
  'OTP_INPUT',
  'OTP_VERIFYING',
  'UNLOCKING',
  'WAITING_DOOR_OPEN',
  'PACKAGE_LOADING',
  'FINISH_CHECK',
  'WAITING_DOOR_CLOSE',
  'LOCKING',
  'COMPLETED',
  'RECOVERY_REQUIRED',
  'MAINTENANCE',
] as const;
export type DeviceState = (typeof deviceStates)[number];
export const DeviceState = {
  BOOT_SAFE: 'BOOT_SAFE',
  CONNECTING: 'CONNECTING',
  IDLE_LOCKED: 'IDLE_LOCKED',
  OFFLINE_LOCKED: 'OFFLINE_LOCKED',
  OTP_INPUT: 'OTP_INPUT',
  OTP_VERIFYING: 'OTP_VERIFYING',
  UNLOCKING: 'UNLOCKING',
  WAITING_DOOR_OPEN: 'WAITING_DOOR_OPEN',
  PACKAGE_LOADING: 'PACKAGE_LOADING',
  FINISH_CHECK: 'FINISH_CHECK',
  WAITING_DOOR_CLOSE: 'WAITING_DOOR_CLOSE',
  LOCKING: 'LOCKING',
  COMPLETED: 'COMPLETED',
  RECOVERY_REQUIRED: 'RECOVERY_REQUIRED',
  MAINTENANCE: 'MAINTENANCE',
} as const;

export const commandActions = ['UNLOCK', 'LOCK', 'TARE', 'SET_CALIBRATION_FACTOR'] as const;
export type CommandAction = (typeof commandActions)[number];
export const CommandAction = {
  UNLOCK: 'UNLOCK',
  LOCK: 'LOCK',
  TARE: 'TARE',
  SET_CALIBRATION_FACTOR: 'SET_CALIBRATION_FACTOR',
} as const;

export const calibrationStatuses = ['SUCCESS', 'FAILED'] as const;
export type CalibrationStatus = (typeof calibrationStatuses)[number];
export const CalibrationStatus = {
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
} as const;

export const deviceConnectionStatuses = ['online', 'offline'] as const;
export type DeviceConnectionStatus = (typeof deviceConnectionStatuses)[number];
export const DeviceConnectionStatus = {
  ONLINE: 'online',
  OFFLINE: 'offline',
} as const;

export const auditActions = [
  'LOGIN',
  'LOGOUT',
  'OTP_CREATED',
  'OTP_VERIFIED',
  'DELIVERY_CANCELLED',
  'CALIBRATION_TARE',
  'CALIBRATION_FACTOR',
  'MANUAL_COMPLETE',
  'ACTUATOR_TEST',
  'WA_PAIRING',
  'NOTIFICATION_RETRY',
] as const;
export type AuditAction = (typeof auditActions)[number];
export const AuditAction = {
  LOGIN: 'LOGIN',
  LOGOUT: 'LOGOUT',
  OTP_CREATED: 'OTP_CREATED',
  OTP_VERIFIED: 'OTP_VERIFIED',
  DELIVERY_CANCELLED: 'DELIVERY_CANCELLED',
  CALIBRATION_TARE: 'CALIBRATION_TARE',
  CALIBRATION_FACTOR: 'CALIBRATION_FACTOR',
  MANUAL_COMPLETE: 'MANUAL_COMPLETE',
  ACTUATOR_TEST: 'ACTUATOR_TEST',
  WA_PAIRING: 'WA_PAIRING',
  NOTIFICATION_RETRY: 'NOTIFICATION_RETRY',
} as const;
