import type {
  ActuatorInferredDoorState,
  BaileysStatus,
  CompletionSource,
  DeliveryStatus,
  DoorState,
  NotificationPurpose,
  NotificationStatus,
  ScaleState,
} from './status.ts';

export interface AuthUser {
  id: string;
  email: string;
  role: 'OWNER';
}

export interface DashboardSummary {
  activeDeliveries: number;
  completedToday: number;
  failedToday: number;
  devicesOnline: number;
  pendingCommands: number;
  failedPublishCount: number;
  serverTime: string;
}

export interface ReadyStatus {
  ready: boolean;
  database: boolean;
  broker: boolean;
}

export interface DeliveryDto {
  id: string;
  deviceId: string;
  status: DeliveryStatus;
  doorState: DoorState;
  actuatorInferredDoorState: ActuatorInferredDoorState;
  scaleState: ScaleState;
  lockVerified: false;
  completionSource: CompletionSource | null;
  weightGrams: number | null;
  createdAt: string;
  expiresAt: string | null;
}

export interface CreateDeliveryResponse extends DeliveryDto {
  otpCode: string;
}

export interface DeliveryEventItem {
  id: string;
  type: string;
  topic: string;
  requestId: string | null;
  receivedAt: string;
  payloadSanitized: Record<string, unknown>;
}

export interface NotificationDetailItem {
  id: string;
  deliveryId: string;
  purpose: NotificationPurpose;
  status: NotificationStatus;
  recipientMasked: string;
  retryCount: number;
  lastError: string | null;
  sentAt: string | null;
  createdAt: string;
}

export interface DeliveryTimelineResponse {
  delivery: DeliveryDto;
  actuatorInferredDoorStateAtCompletion: ActuatorInferredDoorState | null;
  finalWeightGrams: number | null;
  otpAttemptCount: number;
  otpUsedAt: string | null;
  accessGrantedAt: string | null;
  updatedAt: string;
  events: DeliveryEventItem[];
  notifications: NotificationDetailItem[];
}

export interface DeviceDto {
  id: string;
  deviceCode: string;
  active: boolean;
  connection: 'online' | 'offline';
  deviceState: string;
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

export interface ActuatorTestResponse {
  device: DeviceDto;
  commandId: string;
  requestId: string;
  action: 'LOCK' | 'UNLOCK';
  expiresAt: string;
  safetyNote: string;
}

export interface NotificationDto {
  id: string;
  deliveryId: string;
  purpose: NotificationPurpose;
  status: NotificationStatus;
  recipientMasked: string;
  retryCount: number;
  createdAt: string;
}

export interface WhatsAppStatusResponse {
  status: BaileysStatus;
  workerReady: boolean;
  pairingQrAvailable: boolean;
  qrDataUrl: string | null;
  phaseNote: string;
  queue: {
    pending: number;
    processing: number;
    sent: number;
    failed: number;
    retry: number;
  };
  serverTime: string;
}

export interface SettingsResponse {
  otpTtlSeconds: number;
  otpMaxAttempts: number;
  otpLockoutSeconds: number;
  unlockWindowSeconds: number;
  minPackageWeightGrams: number;
  scaleCapacityGrams: number;
  calibrationFactor: number;
  doorStateSource: 'SOLENOID_INFERRED';
  q15RiskAccepted: boolean;
  courierOtpEnabled: boolean;
  calibrationViaDashboard: boolean;
  actuatorTestViaDashboard: boolean;
  flybackInstalled: boolean;
  mqttWsPath: string;
  finishKey: string;
  noopKeys: string[];
  ownerWhatsappMasked: string | null;
}

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

// Stored strictly in memory — never in localStorage or sessionStorage.
let csrfTokenInMemory: string | null = null;
let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  for (const part of document.cookie.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === 'smartbox_csrf') {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

function getCsrfToken(): string | null {
  return csrfTokenInMemory ?? readCsrfCookie();
}

interface Envelope<T> {
  data: T;
  meta?: Record<string, unknown>;
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    skipAuthRedirect?: boolean;
  } = {},
): Promise<Envelope<T>> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET' && path !== '/api/v1/auth/login') {
    const token = getCsrfToken();
    if (token) headers['x-csrf-token'] = token;
  }

  const res = await fetch(path, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const payload = await res.json().catch(() => null);

  if (!res.ok) {
    const code = payload?.error?.code ?? 'REQUEST_FAILED';
    const message = payload?.error?.message ?? `Permintaan gagal (HTTP ${res.status})`;
    if (res.status === 401 && !options.skipAuthRedirect && onUnauthorizedHandler) {
      csrfTokenInMemory = null;
      onUnauthorizedHandler();
    }
    throw new ApiClientError(res.status, code, message);
  }

  const envelope = payload as Envelope<T>;
  const nextCsrf = envelope?.meta?.csrfToken;
  if (typeof nextCsrf === 'string' && nextCsrf.length > 0) {
    csrfTokenInMemory = nextCsrf;
  }
  return envelope;
}

export const api = {
  async healthz(): Promise<{ status: string; service: string }> {
    const res = await request<{ status: string; service: string }>('/healthz', { skipAuthRedirect: true });
    return res.data;
  },

  async readyz(): Promise<ReadyStatus> {
    const res = await fetch('/readyz', { credentials: 'same-origin' });
    const body = await res.json().catch(() => null);
    if (body?.data) return body.data as ReadyStatus;
    return { ready: false, database: false, broker: false };
  },

  async login(email: string, password: string): Promise<{ user: AuthUser; expiresAt: string }> {
    const res = await request<{ user: AuthUser; expiresAt: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuthRedirect: true,
    });
    return res.data;
  },

  async logout(): Promise<void> {
    try {
      await request('/api/v1/auth/logout', { method: 'POST', skipAuthRedirect: true });
    } finally {
      csrfTokenInMemory = null;
    }
  },

  async me(): Promise<AuthUser> {
    const res = await request<{ user: AuthUser }>('/api/v1/auth/me', { skipAuthRedirect: true });
    return res.data.user;
  },

  async dashboardSummary(): Promise<DashboardSummary> {
    const res = await request<DashboardSummary>('/api/v1/dashboard/summary');
    return res.data;
  },

  async listDevices(): Promise<DeviceDto[]> {
    const res = await request<DeviceDto[]>('/api/v1/devices');
    return res.data;
  },

  async getDevice(idOrCode: string): Promise<DeviceDto> {
    const res = await request<DeviceDto>(`/api/v1/devices/${encodeURIComponent(idOrCode)}`);
    return res.data;
  },

  async tareDevice(idOrCode: string): Promise<DeviceDto> {
    const res = await request<DeviceDto>(`/api/v1/devices/${encodeURIComponent(idOrCode)}/calibration/tare`, {
      method: 'POST',
      body: { confirmBoxEmpty: true },
    });
    return res.data;
  },

  async setCalibrationFactor(idOrCode: string, calibrationFactor: number): Promise<DeviceDto> {
    const res = await request<DeviceDto>(`/api/v1/devices/${encodeURIComponent(idOrCode)}/calibration/factor`, {
      method: 'POST',
      body: { calibrationFactor, confirmCalibration: true },
    });
    return res.data;
  },

  async testActuator(
    idOrCode: string,
    action: 'LOCK' | 'UNLOCK',
    reason?: string,
  ): Promise<ActuatorTestResponse> {
    const trimmed = reason?.trim();
    const res = await request<ActuatorTestResponse>(
      `/api/v1/devices/${encodeURIComponent(idOrCode)}/actuator-test`,
      {
        method: 'POST',
        body: {
          action,
          confirmActuatorTest: true,
          ...(trimmed ? { reason: trimmed } : {}),
        },
      },
    );
    return res.data;
  },

  async createDelivery(input: {
    deviceId: string;
    courierWhatsappNumber?: string;
  }): Promise<CreateDeliveryResponse> {
    const res = await request<CreateDeliveryResponse>('/api/v1/deliveries', {
      method: 'POST',
      body: input.courierWhatsappNumber
        ? { deviceId: input.deviceId, courierWhatsappNumber: input.courierWhatsappNumber }
        : { deviceId: input.deviceId },
    });
    return res.data;
  },

  async listDeliveries(query: {
    page?: number;
    pageSize?: number;
    status?: DeliveryStatus | '';
    deviceId?: string;
    from?: string;
    to?: string;
  }): Promise<{ items: DeliveryDto[]; total: number; page: number; pageSize: number }> {
    const params = new URLSearchParams();
    params.set('page', String(query.page ?? 1));
    params.set('pageSize', String(query.pageSize ?? 20));
    if (query.status) params.set('status', query.status);
    if (query.deviceId) params.set('deviceId', query.deviceId);
    if (query.from) params.set('from', query.from);
    if (query.to) params.set('to', query.to);
    const res = await request<{ items: DeliveryDto[]; total: number }>(`/api/v1/deliveries?${params.toString()}`);
    return {
      items: res.data.items,
      total: res.data.total,
      page: Number(res.meta?.page ?? query.page ?? 1),
      pageSize: Number(res.meta?.pageSize ?? query.pageSize ?? 20),
    };
  },

  async getDeliveryTimeline(id: string): Promise<DeliveryTimelineResponse> {
    const res = await request<DeliveryTimelineResponse>(`/api/v1/deliveries/${encodeURIComponent(id)}/timeline`);
    return res.data;
  },

  async cancelDelivery(id: string): Promise<DeliveryDto> {
    const res = await request<DeliveryDto>(`/api/v1/deliveries/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
    });
    return res.data;
  },

  async manualCompleteDelivery(id: string, reason?: string): Promise<DeliveryDto> {
    const trimmed = reason?.trim();
    const res = await request<DeliveryDto>(`/api/v1/deliveries/${encodeURIComponent(id)}/manual-complete`, {
      method: 'POST',
      body: {
        confirmPhysicalVerification: true,
        ...(trimmed ? { reason: trimmed } : {}),
      },
    });
    return res.data;
  },

  async listNotifications(query: {
    page?: number;
    pageSize?: number;
    purpose?: NotificationPurpose | '';
  }): Promise<{ items: NotificationDto[]; total: number }> {
    const params = new URLSearchParams();
    params.set('page', String(query.page ?? 1));
    params.set('pageSize', String(query.pageSize ?? 25));
    if (query.purpose) params.set('purpose', query.purpose);
    const res = await request<{ items: NotificationDto[]; total: number }>(`/api/v1/notifications?${params.toString()}`);
    return res.data;
  },

  async retryNotification(id: string): Promise<NotificationDto> {
    const res = await request<NotificationDto>(`/api/v1/notifications/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    });
    return res.data;
  },

  async whatsappStatus(): Promise<WhatsAppStatusResponse> {
    const res = await request<WhatsAppStatusResponse>('/api/v1/whatsapp/status');
    return res.data;
  },

  async settings(): Promise<SettingsResponse> {
    const res = await request<SettingsResponse>('/api/v1/settings');
    return res.data;
  },
};
