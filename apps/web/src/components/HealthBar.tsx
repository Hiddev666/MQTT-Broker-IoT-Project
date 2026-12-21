import { useEffect, useState } from 'react';
import { api, type DeviceDto, type ReadyStatus, type WhatsAppStatusResponse } from '../lib/api.ts';
import { formatRelativeTime } from '../lib/status.ts';

interface HealthSnapshot {
  apiOk: boolean | null;
  ready: ReadyStatus | null;
  primaryDevice: DeviceDto | null;
  whatsapp: WhatsAppStatusResponse | null;
}

export function HealthBar() {
  const [health, setHealth] = useState<HealthSnapshot>({
    apiOk: null,
    ready: null,
    primaryDevice: null,
    whatsapp: null,
  });

  useEffect(() => {
    let active = true;

    async function load() {
      const [apiRes, readyRes, devicesRes, waRes] = await Promise.allSettled([
        api.healthz(),
        api.readyz(),
        api.listDevices(),
        api.whatsappStatus(),
      ]);
      if (!active) return;

      const devices = devicesRes.status === 'fulfilled' ? devicesRes.value : [];
      setHealth({
        apiOk: apiRes.status === 'fulfilled' && apiRes.value.status === 'ok',
        ready: readyRes.status === 'fulfilled' ? readyRes.value : null,
        primaryDevice: devices[0] ?? null,
        whatsapp: waRes.status === 'fulfilled' ? waRes.value : null,
      });
    }

    void load();
    const timer = window.setInterval(() => void load(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const dotClass = (ok: boolean | null | undefined) =>
    ok === null || ok === undefined ? '' : ok ? 'ok' : 'err';

  const notifPending =
    health.whatsapp
      ? health.whatsapp.queue.pending + health.whatsapp.queue.retry
      : null;
  const notifFailed = health.whatsapp?.queue.failed ?? 0;

  return (
    <div className="health-bar" role="status" aria-label="Status kesehatan sistem">
      <div className="health-item">
        <span className={`health-dot ${dotClass(health.apiOk)}`} aria-hidden="true" />
        <span>API</span>
        <span className="health-value">
          {health.apiOk === null ? '…' : health.apiOk ? 'OK' : 'DOWN'}
        </span>
      </div>

      <div className="health-item">
        <span className={`health-dot ${dotClass(health.ready?.database ?? null)}`} aria-hidden="true" />
        <span>DB</span>
        <span className="health-value">
          {health.ready === null ? '…' : health.ready.database ? 'OK' : 'ERR'}
        </span>
      </div>

      <div className="health-item">
        <span className={`health-dot ${dotClass(health.ready?.broker ?? null)}`} aria-hidden="true" />
        <span>MQTT Broker</span>
        <span className="health-value">
          {health.ready === null ? '…' : health.ready.broker ? 'OK' : 'ERR'}
        </span>
      </div>

      <div className="health-item">
        <span
          className={`health-dot ${
            health.primaryDevice === null
              ? ''
              : health.primaryDevice.connection === 'online'
                ? 'ok'
                : 'warn'
          }`}
          aria-hidden="true"
        />
        <span>Device</span>
        <span className="health-value">
          {health.primaryDevice
            ? `${health.primaryDevice.deviceCode} (${health.primaryDevice.connection}) · ${formatRelativeTime(health.primaryDevice.lastHealthAt)}`
            : '—'}
        </span>
      </div>

      <div className="health-item">
        <span
          className={`health-dot ${
            notifPending === null ? '' : notifFailed > 0 ? 'warn' : 'ok'
          }`}
          aria-hidden="true"
        />
        <span>Notifikasi</span>
        <span className="health-value">
          {notifPending === null
            ? '…'
            : `${notifPending} antre${notifFailed > 0 ? `, ${notifFailed} gagal` : ''}`}
        </span>
      </div>

      <div className="health-item">
        <span
          className={`health-dot ${
            !health.whatsapp
              ? ''
              : health.whatsapp.status === 'CONNECTED'
                ? 'ok'
                : 'warn'
          }`}
          aria-hidden="true"
        />
        <span>Baileys WA</span>
        <span className="health-value">{health.whatsapp?.status ?? '…'}</span>
      </div>
    </div>
  );
}
