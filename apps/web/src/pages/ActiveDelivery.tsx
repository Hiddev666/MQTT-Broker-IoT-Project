import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { api, ApiClientError, type DeliveryTimelineResponse } from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  DOOR_UNVERIFIED_LABEL,
  INFERRED_CLOSED_LABEL,
  INFERRED_OPEN_LABEL,
  LOCK_UNVERIFIED_LABEL,
  completionSourceMeta,
  deliveryStatusMeta,
  effectiveStatus,
  formatDateTime,
  formatWeight,
  inferredDoorLabel,
  inferredDoorTone,
  isActiveStatus,
  notificationStatusMeta,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { ManualCompletePanel } from '../components/ManualCompletePanel.tsx';

const POLL_INTERVAL_MS = 2500;

const STAGES = [
  { key: 'OTP_ISSUED', title: 'OTP Issued', sub: 'Menunggu input kurir' },
  { key: 'ACCESS_GRANTED', title: 'Access Granted', sub: 'Perintah unlock' },
  { key: 'DOOR_OPEN', title: 'INFERRED_OPEN', sub: 'Perkiraan solenoid' },
  { key: 'FINISH_REQUESTED', title: 'Finish Requested', sub: 'Tombol A + berat' },
  { key: 'WAITING_DOOR_CLOSE', title: 'INFERRED_CLOSED', sub: 'Perkiraan solenoid' },
  { key: 'COMPLETED', title: 'Completed', sub: 'Q15=C / manual' },
] as const;

function stageIndex(status: string): number {
  if (status === 'OTP_ISSUED') return 0;
  if (status === 'ACCESS_GRANTED') return 1;
  if (status === 'DOOR_OPEN') return 2;
  if (status === 'FINISH_REQUESTED') return 3;
  if (status === 'WAITING_DOOR_CLOSE' || status === 'LOCKING') return 4;
  if (status === 'COMPLETED') return 5;
  return -1;
}

export function ActiveDeliveryPage() {
  const navigate = useNavigate();
  const [timeline, setTimeline] = useState<DeliveryTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdated, setLastUpdated] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadActive = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const list = await api.listDeliveries({ page: 1, pageSize: 15 });
      const active = list.items.find((item) => isActiveStatus(item.status)) ?? null;
      if (!active) {
        setTimeline(null);
      } else {
        const detail = await api.getDeliveryTimeline(active.id);
        setTimeline(detail);
      }
      setLastUpdated(new Date().toISOString());
      setError(null);
    } catch {
      setError('Gagal memperbarui status transaksi aktif.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadActive(true);
    const timer = window.setInterval(() => void loadActive(false), POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [loadActive]);

  async function handleCancel(id: string) {
    setCancelling(true);
    setError(null);
    try {
      await api.cancelDelivery(id);
      await loadActive(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal membatalkan transaksi.');
    } finally {
      setCancelling(false);
    }
  }

  const delivery = timeline?.delivery ?? null;
  const receivedNotif = timeline?.notifications.find((n) => n.purpose === 'DELIVERY_RECEIVED');
  const currentEffective = delivery ? effectiveStatus(delivery.status, receivedNotif?.status) : null;
  const currentStage = delivery ? stageIndex(delivery.status) : -1;

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Delivery Aktif (Live Monitor)</h1>
          <p className="page-subtitle">
            Polling otomatis setiap 2,5 detik (tanpa koneksi MQTT langsung dari browser).
            {lastUpdated ? ` Terakhir sinkron: ${formatDateTime(lastUpdated)}.` : ''}
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void loadActive(false)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Sinkron Sekarang</span>
          </button>
        </div>
      </div>

      <div className="alert alert-warning">
        <ShieldAlert size={18} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>Tanpa reed switch & sensor bolt (Q15=C):</strong> Status pintu fisik selalu{' '}
          <code>doorState=UNKNOWN</code> ({DOOR_UNVERIFIED_LABEL}). Penyelesaian otomatis menampilkan{' '}
          <strong>&ldquo;{INFERRED_CLOSED_LABEL}&rdquo;</strong>, bukan fakta fisik <code>CLOSED</code>.
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading && !timeline ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 10 }}>Memeriksa transaksi aktif…</div>
        </div>
      ) : !delivery || !timeline ? (
        <div className="card state-box">
          <div className="state-title">Tidak ada transaksi delivery yang sedang aktif</div>
          <p style={{ margin: '6px 0 16px' }}>
            Sistem akan otomatis menampilkan progres saat OTP diterbitkan atau digunakan oleh kurir.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate('/deliveries/create')}
            >
              Buat OTP Baru
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => navigate('/deliveries')}
            >
              Buka Riwayat
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>ID TRANSAKSI AKTIF</div>
                <div className="mono" style={{ fontSize: 15, fontWeight: 700 }}>
                  {delivery.id}
                </div>
              </div>
              <div className="row">
                {currentEffective && (
                  <StatusBadge tone={deliveryStatusMeta(currentEffective).tone}>
                    {deliveryStatusMeta(currentEffective).label}
                  </StatusBadge>
                )}
                {delivery.status === 'OTP_ISSUED' && (
                  <button
                    type="button"
                    className="btn btn-danger-outline btn-sm"
                    disabled={cancelling}
                    onClick={() => void handleCancel(delivery.id)}
                  >
                    <XCircle size={14} aria-hidden="true" />
                    <span>{cancelling ? 'Membatalkan…' : 'Batalkan OTP'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => navigate(`/deliveries/${delivery.id}`)}
                >
                  Halaman Detail
                </button>
              </div>
            </div>

            <div className="stages" aria-label="Tahapan transaksi">
              {STAGES.map((stage, idx) => {
                const cls =
                  idx < currentStage ? 'stage-step done' : idx === currentStage ? 'stage-step current' : 'stage-step';
                return (
                  <div key={stage.key} className={cls}>
                    <div className="stage-title">{stage.title}</div>
                    <div className="stage-sub">
                      {stage.key === 'DOOR_OPEN'
                        ? INFERRED_OPEN_LABEL
                        : stage.key === 'WAITING_DOOR_CLOSE'
                          ? INFERRED_CLOSED_LABEL
                          : stage.sub}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">Device</div>
                <div className="kv-value mono">{delivery.deviceId}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Berat Terakhir</div>
                <div className="kv-value">{formatWeight(timeline.finalWeightGrams ?? delivery.weightGrams)}</div>
                <div className="kv-note">Scale state: {delivery.scaleState}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Door State (Fisik)</div>
                <div className="kv-value">
                  <StatusBadge tone="neutral">{delivery.doorState}</StatusBadge>
                </div>
                <div className="kv-note">{DOOR_UNVERIFIED_LABEL}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Inferensi Solenoid</div>
                <div className="kv-value">
                  <StatusBadge tone={inferredDoorTone(delivery.actuatorInferredDoorState)}>
                    {delivery.actuatorInferredDoorState}
                  </StatusBadge>
                </div>
                <div className="kv-note">{inferredDoorLabel(delivery.actuatorInferredDoorState)}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Lock Verified</div>
                <div className="kv-value">
                  <StatusBadge tone="warning">false</StatusBadge>
                </div>
                <div className="kv-note">{LOCK_UNVERIFIED_LABEL}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Completion Source</div>
                <div className="kv-value">
                  <StatusBadge tone={completionSourceMeta(delivery.completionSource).tone}>
                    {completionSourceMeta(delivery.completionSource).label}
                  </StatusBadge>
                </div>
                <div className="kv-note">{completionSourceMeta(delivery.completionSource).detail}</div>
              </div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h2 className="card-title" style={{ marginBottom: 12 }}>
                Timeline Event (Sanitized)
              </h2>
              {timeline.events.length === 0 ? (
                <div className="state-box" style={{ padding: '20px 10px' }}>
                  Belum ada event perangkat untuk transaksi ini.
                </div>
              ) : (
                <div className="timeline">
                  {timeline.events.map((ev) => (
                    <div key={ev.id} className="timeline-item">
                      <span className="timeline-dot" aria-hidden="true" />
                      <div className="timeline-body">
                        <div className="timeline-title mono">{ev.type}</div>
                        <div className="timeline-meta">
                          {formatDateTime(ev.receivedAt)} · {ev.topic}
                        </div>
                        {Object.keys(ev.payloadSanitized).length > 0 && (
                          <pre className="timeline-json">{JSON.stringify(ev.payloadSanitized, null, 2)}</pre>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="stack">
              <div className="card">
                <h2 className="card-title" style={{ marginBottom: 12 }}>
                  Status Notifikasi Terkait
                </h2>
                {timeline.notifications.length === 0 ? (
                  <div className="state-box" style={{ padding: '16px 10px' }}>
                    Belum ada notifikasi pada transaksi ini.
                  </div>
                ) : (
                  <div className="stack" style={{ gap: 10 }}>
                    {timeline.notifications.map((n) => (
                      <div key={n.id} className="kv-item" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ fontWeight: 600 }}>{n.purpose}</div>
                          <div className="kv-note">{n.recipientMasked} · retry: {n.retryCount}</div>
                        </div>
                        <StatusBadge tone={notificationStatusMeta(n.status).tone}>{n.status}</StatusBadge>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <ManualCompletePanel
                deliveryId={delivery.id}
                onCompleted={() => void loadActive(false)}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
