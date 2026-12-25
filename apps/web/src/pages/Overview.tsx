import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, KeyRound, RefreshCw } from 'lucide-react';
import {
  api,
  type DashboardSummary,
  type DeliveryDto,
  type DeviceDto,
  type NotificationDto,
} from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  DOOR_UNVERIFIED_LABEL,
  deliveryStatusMeta,
  formatDateTime,
  formatRelativeTime,
  formatWeight,
  inferredDoorLabel,
  inferredDoorTone,
  isActiveStatus,
  liveWeightMeta,
  notificationStatusMeta,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

export function OverviewPage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [recentDeliveries, setRecentDeliveries] = useState<DeliveryDto[]>([]);
  const [lastNotification, setLastNotification] = useState<NotificationDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const [sumRes, devRes, delRes, notifRes] = await Promise.all([
        api.dashboardSummary(),
        api.listDevices(),
        api.listDeliveries({ page: 1, pageSize: 10 }),
        api.listNotifications({ page: 1, pageSize: 1 }),
      ]);
      setSummary(sumRes);
      setDevices(devRes);
      setRecentDeliveries(delRes.items);
      setLastNotification(notifRes.items[0] ?? null);
      setError(null);
    } catch {
      setError('Gagal memuat ringkasan dashboard. Silakan coba muat ulang.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => void load(false), 5_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const activeDelivery = recentDeliveries.find((d) => isActiveStatus(d.status)) ?? null;

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Overview</h1>
          <p className="page-subtitle">
            Ringkasan kondisi kotak paket pintar, transaksi aktif, dan notifikasi terakhir.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void load(false)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => navigate('/deliveries/create')}
          >
            <KeyRound size={15} aria-hidden="true" />
            <span>Buat OTP Baru</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && !summary ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 10 }}>Memuat ringkasan sistem…</div>
        </div>
      ) : (
        <>
          <div className="grid-kpi">
            <div className="kpi-card">
              <div className="kpi-label">Device Online</div>
              <div className="kpi-value">
                {summary?.devicesOnline ?? 0} / {devices.length}
              </div>
              <div className="kpi-meta">
                {devices[0] ? `Terakhir terlihat: ${formatRelativeTime(devices[0].lastHealthAt)}` : 'Belum ada device'}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Transaksi Aktif</div>
              <div className="kpi-value">{summary?.activeDeliveries ?? 0}</div>
              <div className="kpi-meta">Di luar status OTP_ISSUED</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Paket Diterima (24 jam)</div>
              <div className="kpi-value">{summary?.completedToday ?? 0}</div>
              <div className="kpi-meta">Status COMPLETED</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Transaksi Gagal (24 jam)</div>
              <div className="kpi-value">{summary?.failedToday ?? 0}</div>
              <div className="kpi-meta">Status FAILED</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Perintah Tertunda</div>
              <div className="kpi-value">{summary?.pendingCommands ?? 0}</div>
              <div className="kpi-meta">Failed publish: {summary?.failedPublishCount ?? 0}</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Transaksi Aktif Saat Ini</h2>
                  <p className="card-description">{DOOR_UNVERIFIED_LABEL}</p>
                </div>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => navigate('/deliveries/active')}
                >
                  <Activity size={14} aria-hidden="true" />
                  <span>Monitor Live</span>
                </button>
              </div>

              {activeDelivery ? (
                <div className="stack" style={{ gap: 10 }}>
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span className="mono" style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {activeDelivery.id}
                    </span>
                    <StatusBadge tone={deliveryStatusMeta(activeDelivery.status).tone}>
                      {deliveryStatusMeta(activeDelivery.status).label}
                    </StatusBadge>
                  </div>
                  <div className="kv-grid">
                    <div className="kv-item">
                      <div className="kv-label">Device</div>
                      <div className="kv-value mono">{activeDelivery.deviceId}</div>
                    </div>
                    <div className="kv-item">
                      <div className="kv-label">Berat</div>
                      <div className="kv-value">{formatWeight(activeDelivery.weightGrams)}</div>
                    </div>
                    <div className="kv-item">
                      <div className="kv-label">Inferensi Solenoid</div>
                      <div className="kv-value">
                        <StatusBadge tone={inferredDoorTone(activeDelivery.actuatorInferredDoorState)}>
                          {activeDelivery.actuatorInferredDoorState}
                        </StatusBadge>
                      </div>
                      <div className="kv-note">{inferredDoorLabel(activeDelivery.actuatorInferredDoorState)}</div>
                    </div>
                  </div>
                  <div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => navigate(`/deliveries/${activeDelivery.id}`)}
                    >
                      <span>Lihat Detail</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="state-box" style={{ padding: '22px 10px' }}>
                  <div className="state-title">Tidak ada transaksi aktif</div>
                  <div>Buat OTP baru untuk memulai pengiriman paket.</div>
                </div>
              )}
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Perangkat & Notifikasi Terakhir</h2>
                  <p className="card-description">Status terbaru dari backend & outbox</p>
                </div>
              </div>

              <div className="stack" style={{ gap: 12 }}>
                {devices.map((device) => (
                  <div
                    key={device.id}
                    className="kv-item"
                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}
                  >
                    <div>
                      <div className="kv-value mono" style={{ marginTop: 0 }}>
                        {device.deviceCode}
                      </div>
                      <div className="kv-note">
                        State: {device.deviceState} · Scale: {device.scaleState} · Berat Live:{' '}
                        {formatWeight(device.lastWeightGrams)} ({formatRelativeTime(device.lastWeightAt)}) · FW:{' '}
                        {device.firmwareVersion ?? '—'}
                      </div>
                    </div>
                    <div className="row">
                      <StatusBadge tone={device.connection === 'online' ? 'success' : 'warning'}>
                        {device.connection.toUpperCase()}
                      </StatusBadge>
                      <StatusBadge
                        tone={liveWeightMeta(device.lastWeightAt, device.connection).tone}
                        title={device.lastWeightAt ? formatDateTime(device.lastWeightAt) : 'Belum ada pembacaan'}
                      >
                        {liveWeightMeta(device.lastWeightAt, device.connection).label}
                      </StatusBadge>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => navigate(`/devices/${device.deviceCode}`)}
                      >
                        Detail
                      </button>
                    </div>
                  </div>
                ))}

                <div className="kv-item">
                  <div className="kv-label">Notifikasi Terakhir</div>
                  {lastNotification ? (
                    <div style={{ marginTop: 6, display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                      <div>
                        <span style={{ fontWeight: 600 }}>{lastNotification.purpose}</span>
                        <span style={{ color: 'var(--text-muted)', marginLeft: 6 }}>
                          → {lastNotification.recipientMasked}
                        </span>
                        <div className="kv-note">{formatDateTime(lastNotification.createdAt)}</div>
                      </div>
                      <StatusBadge tone={notificationStatusMeta(lastNotification.status).tone}>
                        {lastNotification.status}
                      </StatusBadge>
                    </div>
                  ) : (
                    <div className="kv-note" style={{ marginTop: 4 }}>
                      Belum ada catatan notifikasi.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Transaksi Terbaru</h2>
                <p className="card-description">Kode OTP tidak pernah ditampilkan ulang pada riwayat.</p>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => navigate('/deliveries')}
              >
                Semua Riwayat
              </button>
            </div>

            {recentDeliveries.length === 0 ? (
              <div className="state-box">
                <div className="state-title">Belum ada pengiriman</div>
                <div>Riwayat akan muncul setelah OTP dibuat.</div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>ID Transaksi</th>
                      <th>Device</th>
                      <th>Status</th>
                      <th>Door (Fisik)</th>
                      <th>Berat</th>
                      <th>Dibuat</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {recentDeliveries.slice(0, 5).map((d) => {
                      const meta = deliveryStatusMeta(d.status);
                      return (
                        <tr key={d.id}>
                          <td className="mono">{d.id.slice(0, 8)}…</td>
                          <td className="mono">{d.deviceId}</td>
                          <td>
                            <StatusBadge tone={meta.tone}>{meta.label}</StatusBadge>
                          </td>
                          <td>
                            <StatusBadge tone="neutral">{d.doorState}</StatusBadge>
                          </td>
                          <td>{formatWeight(d.weightGrams)}</td>
                          <td>{formatDateTime(d.createdAt)}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => navigate(`/deliveries/${d.id}`)}
                            >
                              Detail
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
