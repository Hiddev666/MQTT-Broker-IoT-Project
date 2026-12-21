import { DeliveryStatus, type DeliveryStatus as DeliveryStatusValue } from '@smartbox/contracts';

export const ACTIVE_DELIVERY_STATUSES: DeliveryStatusValue[] = [
  DeliveryStatus.OTP_ISSUED,
  DeliveryStatus.ACCESS_GRANTED,
  DeliveryStatus.DOOR_OPEN,
  DeliveryStatus.FINISH_REQUESTED,
  DeliveryStatus.WAITING_DOOR_CLOSE,
  DeliveryStatus.LOCKING,
];

const TRANSITIONS: Readonly<Record<DeliveryStatusValue, readonly DeliveryStatusValue[]>> = {
  [DeliveryStatus.OTP_ISSUED]: [
    DeliveryStatus.ACCESS_GRANTED,
    DeliveryStatus.EXPIRED,
    DeliveryStatus.CANCELLED,
    DeliveryStatus.LOCKED_OUT,
    DeliveryStatus.FAILED,
  ],
  [DeliveryStatus.ACCESS_GRANTED]: [
    DeliveryStatus.DOOR_OPEN,
    DeliveryStatus.ACCESS_TIMEOUT,
    DeliveryStatus.LOCK_FAILED,
    DeliveryStatus.FAILED,
    DeliveryStatus.COMPLETED,
  ],
  [DeliveryStatus.DOOR_OPEN]: [
    DeliveryStatus.FINISH_REQUESTED,
    DeliveryStatus.ACCESS_TIMEOUT,
    DeliveryStatus.LOCK_FAILED,
    DeliveryStatus.FAILED,
    DeliveryStatus.COMPLETED,
  ],
  [DeliveryStatus.FINISH_REQUESTED]: [
    DeliveryStatus.WAITING_DOOR_CLOSE,
    DeliveryStatus.LOCK_FAILED,
    DeliveryStatus.FAILED,
    DeliveryStatus.COMPLETED,
  ],
  [DeliveryStatus.WAITING_DOOR_CLOSE]: [
    DeliveryStatus.LOCKING,
    DeliveryStatus.LOCK_FAILED,
    DeliveryStatus.FAILED,
    DeliveryStatus.COMPLETED,
  ],
  [DeliveryStatus.LOCKING]: [
    DeliveryStatus.COMPLETED,
    DeliveryStatus.LOCK_FAILED,
    DeliveryStatus.FAILED,
  ],
  [DeliveryStatus.COMPLETED]: [],
  [DeliveryStatus.EXPIRED]: [],
  [DeliveryStatus.CANCELLED]: [],
  [DeliveryStatus.LOCKED_OUT]: [],
  [DeliveryStatus.ACCESS_TIMEOUT]: [],
  [DeliveryStatus.LOCK_FAILED]: [],
  [DeliveryStatus.FAILED]: [],
};

export function isTerminalDeliveryStatus(status: DeliveryStatusValue): boolean {
  return TRANSITIONS[status].length === 0;
}

export function isActiveDeliveryStatus(status: DeliveryStatusValue): boolean {
  return ACTIVE_DELIVERY_STATUSES.includes(status);
}

export function canTransitionDelivery(from: DeliveryStatusValue, to: DeliveryStatusValue): boolean {
  if (from === to) return true;
  return TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(
    readonly from: DeliveryStatusValue,
    readonly to: DeliveryStatusValue,
  ) {
    super(`Invalid delivery transition: ${from} -> ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertDeliveryTransition(from: DeliveryStatusValue, to: DeliveryStatusValue): void {
  if (!canTransitionDelivery(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}
