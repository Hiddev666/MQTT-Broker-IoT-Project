export type DeliveryStatus =
  | 'OTP_ISSUED'
  | 'ACCESS_GRANTED'
  | 'DOOR_OPEN'
  | 'FINISH_REQUESTED'
  | 'WAITING_DOOR_CLOSE'
  | 'LOCKING'
  | 'COMPLETED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'LOCKED_OUT'
  | 'ACCESS_TIMEOUT'
  | 'LOCK_FAILED'
  | 'FAILED';

export type DoorState = 'OPEN' | 'CLOSED' | 'UNKNOWN';
export type ActuatorInferredDoorState = 'INFERRED_OPEN' | 'INFERRED_CLOSED' | 'UNKNOWN';
export type ScaleState = 'READY' | 'UNSTABLE' | 'FAULT' | 'OVERLOAD' | 'UNKNOWN';
export type CompletionSource = 'DEVICE_EVENT' | 'MANUAL_ADMIN' | 'SOLENOID_INFERRED';
export type NotificationPurpose = 'OTP_COURIER' | 'DELIVERY_RECEIVED';
export type NotificationStatus = 'PENDING' | 'PROCESSING' | 'SENT' | 'FAILED' | 'RETRY';
export type BaileysStatus = 'CONNECTED' | 'DISCONNECTED' | 'PAIRING_REQUIRED' | 'RECONNECTING';
export type EffectiveStatus = DeliveryStatus | 'DELIVERED';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

export const INFERRED_CLOSED_LABEL = 'diperkirakan tertutup dari status solenoid (tanpa sensor)';
export const INFERRED_OPEN_LABEL = 'diperkirakan terbuka dari status solenoid (tanpa sensor)';
export const INFERRED_UNKNOWN_LABEL = 'status solenoid tidak diketahui';
export const DOOR_UNVERIFIED_LABEL = 'Status pintu tidak terverifikasi (tanpa reed switch)';
export const LOCK_UNVERIFIED_LABEL = 'UNVERIFIED (tanpa sensor bolt)';

export const ACTIVE_DELIVERY_STATUSES: readonly DeliveryStatus[] = [
  'OTP_ISSUED',
  'ACCESS_GRANTED',
  'DOOR_OPEN',
  'FINISH_REQUESTED',
  'WAITING_DOOR_CLOSE',
  'LOCKING',
];

export function isActiveStatus(status: DeliveryStatus): boolean {
  return ACTIVE_DELIVERY_STATUSES.includes(status);
}

export function effectiveStatus(
  deliveryStatus: EffectiveStatus,
  notificationStatus: NotificationStatus | undefined,
): EffectiveStatus {
  if (deliveryStatus === 'COMPLETED' && notificationStatus === 'SENT') {
    return 'DELIVERED';
  }
  return deliveryStatus;
}

export function deliveryStatusMeta(status: EffectiveStatus): { label: string; tone: BadgeTone; hint: string } {
  const map: Record<EffectiveStatus, { label: string; tone: BadgeTone; hint: string }> = {
    OTP_ISSUED: {
      label: 'OTP Diterbitkan',
      tone: 'info',
      hint: 'Menunggu kurir memasukkan OTP di box.',
    },
    ACCESS_GRANTED: {
      label: 'Akses Diberikan',
      tone: 'info',
      hint: 'OTP terverifikasi; perintah unlock dikirim ke perangkat.',
    },
    DOOR_OPEN: {
      label: 'Inferensi Terbuka',
      tone: 'warning',
      hint: INFERRED_OPEN_LABEL,
    },
    FINISH_REQUESTED: {
      label: 'Finish Diminta',
      tone: 'warning',
      hint: 'Kurir menekan tombol A; memvalidasi berat stabil.',
    },
    WAITING_DOOR_CLOSE: {
      label: 'Menunggu Inferensi Tutup',
      tone: 'warning',
      hint: 'Menunggu solenoid kembali ke posisi mengunci.',
    },
    LOCKING: {
      label: 'Mengunci',
      tone: 'warning',
      hint: 'Perintah lock sedang diterapkan.',
    },
    COMPLETED: {
      label: 'COMPLETED (belum ternotifikasi)',
      tone: 'success',
      hint: 'Transaksi selesai; notifikasi WA pemilik belum berstatus SENT.',
    },
    DELIVERED: {
      label: 'DELIVERED (selesai + WA terkirim)',
      tone: 'success',
      hint: 'Transaksi selesai dan notifikasi WA pemilik sudah SENT.',
    },
    EXPIRED: {
      label: 'Kedaluwarsa',
      tone: 'neutral',
      hint: 'OTP melewati batas waktu sebelum digunakan.',
    },
    CANCELLED: {
      label: 'Dibatalkan',
      tone: 'neutral',
      hint: 'Transaksi dibatalkan sebelum OTP digunakan.',
    },
    LOCKED_OUT: {
      label: 'Terkunci (Lockout)',
      tone: 'danger',
      hint: 'Terlalu banyak percobaan OTP salah.',
    },
    ACCESS_TIMEOUT: {
      label: 'Timeout Akses',
      tone: 'danger',
      hint: 'Jendela unlock habis; perangkat dipaksa mengunci.',
    },
    LOCK_FAILED: {
      label: 'Gagal Mengunci',
      tone: 'danger',
      hint: 'Perlu pemeriksaan fisik dan recovery manual.',
    },
    FAILED: {
      label: 'Gagal',
      tone: 'danger',
      hint: 'Transaksi berakhir gagal.',
    },
  };
  return map[status];
}

export function inferredDoorLabel(state: ActuatorInferredDoorState): string {
  if (state === 'INFERRED_OPEN') return INFERRED_OPEN_LABEL;
  if (state === 'INFERRED_CLOSED') return INFERRED_CLOSED_LABEL;
  return INFERRED_UNKNOWN_LABEL;
}

export function inferredDoorTone(state: ActuatorInferredDoorState): BadgeTone {
  if (state === 'INFERRED_OPEN') return 'warning';
  if (state === 'INFERRED_CLOSED') return 'info';
  return 'neutral';
}

export function completionSourceMeta(source: CompletionSource | null): { label: string; tone: BadgeTone; detail: string } {
  if (source === 'SOLENOID_INFERRED') {
    return {
      label: 'SOLENOID_INFERRED',
      tone: 'warning',
      detail: `Q15=C: ${INFERRED_CLOSED_LABEL}`,
    };
  }
  if (source === 'MANUAL_ADMIN') {
    return {
      label: 'MANUAL_ADMIN',
      tone: 'info',
      detail: 'Dikonfirmasi manual oleh owner (fallback recovery).',
    };
  }
  if (source === 'DEVICE_EVENT') {
    return {
      label: 'DEVICE_EVENT',
      tone: 'success',
      detail: 'Sensor fisik pintu (tidak aktif sebelum migrasi reed).',
    };
  }
  return {
    label: 'Belum selesai',
    tone: 'neutral',
    detail: 'Belum ada sumber penyelesaian.',
  };
}

export function notificationStatusMeta(status: NotificationStatus): { label: string; tone: BadgeTone } {
  const map: Record<NotificationStatus, { label: string; tone: BadgeTone }> = {
    PENDING: { label: 'PENDING', tone: 'warning' },
    PROCESSING: { label: 'PROCESSING', tone: 'info' },
    SENT: { label: 'SENT', tone: 'success' },
    FAILED: { label: 'FAILED', tone: 'danger' },
    RETRY: { label: 'RETRY', tone: 'warning' },
  };
  return map[status];
}

export function scaleStateMeta(state: ScaleState): { label: string; tone: BadgeTone } {
  const map: Record<ScaleState, { label: string; tone: BadgeTone }> = {
    READY: { label: 'READY', tone: 'success' },
    UNSTABLE: { label: 'UNSTABLE', tone: 'warning' },
    FAULT: { label: 'FAULT', tone: 'danger' },
    OVERLOAD: { label: 'OVERLOAD', tone: 'danger' },
    UNKNOWN: { label: 'UNKNOWN', tone: 'neutral' },
  };
  return map[state];
}

export function liveWeightMeta(
  lastWeightAt: string | null | undefined,
  connection: 'online' | 'offline',
): { label: string; tone: BadgeTone; stale: boolean } {
  if (!lastWeightAt) return { label: 'Belum ada data', tone: 'neutral', stale: true };
  const ageMs = Date.now() - Date.parse(lastWeightAt);
  if (Number.isNaN(ageMs)) return { label: 'Waktu tidak valid', tone: 'warning', stale: true };
  if (connection === 'offline' || ageMs > 60_000) {
    return { label: 'Stale', tone: 'danger', stale: true };
  }
  if (ageMs > 12_000) return { label: 'Terlambat', tone: 'warning', stale: true };
  return { label: 'Live', tone: 'success', stale: false };
}

export function baileysStatusMeta(status: BaileysStatus): { label: string; tone: BadgeTone } {
  const map: Record<BaileysStatus, { label: string; tone: BadgeTone }> = {
    CONNECTED: { label: 'CONNECTED', tone: 'success' },
    DISCONNECTED: { label: 'DISCONNECTED', tone: 'neutral' },
    PAIRING_REQUIRED: { label: 'PAIRING_REQUIRED', tone: 'warning' },
    RECONNECTING: { label: 'RECONNECTING', tone: 'info' },
  };
  return map[status];
}

export const E164_REGEX = /^\+?[1-9]\d{7,14}$/;

export function isValidE164(value: string): boolean {
  return E164_REGEX.test(value.trim());
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
}

export function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return 'belum pernah';
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  const sec = Math.max(0, Math.floor(ms / 1000));
  if (sec < 60) return `${sec} detik lalu`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} menit lalu`;
  const hrs = Math.floor(min / 60);
  if (hrs < 24) return `${hrs} jam lalu`;
  return `${Math.floor(hrs / 24)} hari lalu`;
}

export function formatWeight(grams: number | null | undefined): string {
  if (grams === null || grams === undefined) return '—';
  return `${grams.toLocaleString('id-ID')} g`;
}

export function formatCountdown(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(remainingSec));
  const m = Math.floor(clamped / 60);
  const s = clamped % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
