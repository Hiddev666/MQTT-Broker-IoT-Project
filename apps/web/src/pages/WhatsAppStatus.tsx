import { useCallback, useEffect, useState } from 'react';
import { Info, MessageCircle, QrCode, RefreshCw, RotateCcw } from 'lucide-react';
import {
  api,
  ApiClientError,
  type NotificationDto,
  type WhatsAppStatusResponse,
} from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  baileysStatusMeta,
  formatDateTime,
  notificationStatusMeta,
  type NotificationPurpose,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

export function WhatsAppStatusPage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [notifications, setNotifications] = useState<NotificationDto[]>([]);
  const [total, setTotal] = useState(0);
  const [purposeFilter, setPurposeFilter] = useState<NotificationPurpose | ''>('');
  const [loading, setLoading] = useState(true);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const [waRes, notifRes] = await Promise.all([
        api.whatsappStatus(),
        api.listNotifications({
          page: 1,
          pageSize: 30,
          purpose: purposeFilter || undefined,
        }),
      ]);
      setStatus(waRes);
      setNotifications(notifRes.items);
      setTotal(notifRes.total);
      setError(null);
    } catch {
      setError('Gagal memuat status WhatsApp dan antrean notifikasi.');
    } finally {
      setLoading(false);
    }
  }, [purposeFilter]);

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => void load(false), 10_000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function handleRetry(id: string) {
    setRetryingId(id);
    setError(null);
    try {
      await api.retryNotification(id);
      await load(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal melakukan retry notifikasi.');
    } finally {
      setRetryingId(null);
    }
  }

  const badgeMeta = status ? baileysStatusMeta(status.status) : null;

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Status WhatsApp & Notifikasi</h1>
          <p className="page-subtitle">
            Status koneksi Baileys (<code>CONNECTED</code>, <code>DISCONNECTED</code>, <code>PAIRING_REQUIRED</code>,{' '}
            <code>RECONNECTING</code>) dan antrean notifikasi outbox.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void load(false)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && !status ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 8 }}>Memuat status WhatsApp…</div>
        </div>
      ) : status ? (
        <>
          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <MessageCircle size={20} color="var(--primary)" aria-hidden="true" />
                <div>
                  <h2 className="card-title">Koneksi Worker Baileys</h2>
                  <p className="card-description">
                    Worker aktif: {status.workerReady ? 'Ya' : 'Belum aktif'} · Terakhir dicek:{' '}
                    {formatDateTime(status.serverTime)}
                  </p>
                </div>
              </div>
              {badgeMeta && <StatusBadge tone={badgeMeta.tone}>{badgeMeta.label}</StatusBadge>}
            </div>

            <div className="alert alert-info">
              <Info size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{status.phaseNote}</span>
            </div>

            {status.status === 'PAIRING_REQUIRED' && (
              <div className="kv-item" style={{ textAlign: 'center', padding: 24 }}>
                <QrCode size={28} aria-hidden="true" />
                <div className="state-title" style={{ marginTop: 8 }}>
                  QR Pairing Diperlukan
                </div>
                {status.qrDataUrl ? (
                  <img
                    src={status.qrDataUrl}
                    alt="QR Code pairing WhatsApp"
                    style={{ maxWidth: 240, marginTop: 12, borderRadius: 8 }}
                  />
                ) : (
                  <div className="kv-note">Menunggu QR pairing dari worker Phase 6…</div>
                )}
              </div>
            )}

            <div className="grid-kpi" style={{ marginBottom: 0 }}>
              <div className="kpi-card">
                <div className="kpi-label">PENDING</div>
                <div className="kpi-value">{status.queue.pending}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">PROCESSING</div>
                <div className="kpi-value">{status.queue.processing}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">RETRY</div>
                <div className="kpi-value">{status.queue.retry}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">SENT</div>
                <div className="kpi-value">{status.queue.sent}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">FAILED</div>
                <div className="kpi-value">{status.queue.failed}</div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Log Antrean Notifikasi ({total})</h2>
                <p className="card-description">
                  Pesan OTP disimpan terenkripsi; nomor tujuan ditampilkan dalam bentuk masked.
                </p>
              </div>
              <select
                className="select"
                style={{ width: 'auto' }}
                aria-label="Filter tujuan notifikasi"
                value={purposeFilter}
                onChange={(e) => setPurposeFilter(e.target.value as NotificationPurpose | '')}
              >
                <option value="">Semua tujuan</option>
                <option value="OTP_COURIER">OTP_COURIER</option>
                <option value="DELIVERY_RECEIVED">DELIVERY_RECEIVED</option>
              </select>
            </div>

            {notifications.length === 0 ? (
              <div className="state-box">
                <div className="state-title">Belum ada notifikasi tercatat</div>
                <div>Notifikasi akan masuk outbox saat OTP dibuat (dengan nomor kurir) atau saat delivery selesai.</div>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Purpose</th>
                      <th>Penerima (Masked)</th>
                      <th>Status</th>
                      <th>Retry</th>
                      <th>Transaksi</th>
                      <th>Dibuat</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {notifications.map((n) => (
                      <tr key={n.id}>
                        <td className="mono">{n.purpose}</td>
                        <td className="mono">{n.recipientMasked}</td>
                        <td>
                          <StatusBadge tone={notificationStatusMeta(n.status).tone}>{n.status}</StatusBadge>
                        </td>
                        <td>{n.retryCount}</td>
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => navigate(`/deliveries/${n.deliveryId}`)}
                          >
                            {n.deliveryId.slice(0, 8)}…
                          </button>
                        </td>
                        <td>{formatDateTime(n.createdAt)}</td>
                        <td>
                          {(n.status === 'FAILED' || n.status === 'RETRY') && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              disabled={retryingId === n.id}
                              onClick={() => void handleRetry(n.id)}
                            >
                              <RotateCcw size={13} aria-hidden="true" />
                              <span>{retryingId === n.id ? '…' : 'Retry'}</span>
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
