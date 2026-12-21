import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, RefreshCw, RotateCcw, XCircle } from 'lucide-react';
import { api, ApiClientError, type DeliveryTimelineResponse } from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  DOOR_UNVERIFIED_LABEL,
  LOCK_UNVERIFIED_LABEL,
  completionSourceMeta,
  deliveryStatusMeta,
  effectiveStatus,
  formatDateTime,
  formatWeight,
  inferredDoorLabel,
  inferredDoorTone,
  notificationStatusMeta,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { ManualCompletePanel } from '../components/ManualCompletePanel.tsx';

interface DeliveryDetailPageProps {
  deliveryId: string;
}

const TERMINAL_STATUSES = new Set(['COMPLETED', 'EXPIRED', 'CANCELLED', 'FAILED']);

export function DeliveryDetailPage({ deliveryId }: DeliveryDetailPageProps) {
  const navigate = useNavigate();
  const [detail, setDetail] = useState<DeliveryTimelineResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await api.getDeliveryTimeline(deliveryId);
      setDetail(res);
      setError(null);
    } catch (err) {
      setError(
        err instanceof ApiClientError && err.status === 404
          ? 'Transaksi pengiriman tidak ditemukan.'
          : 'Gagal memuat detail pengiriman.',
      );
    } finally {
      setLoading(false);
    }
  }, [deliveryId]);

  useEffect(() => {
    void load(true);
  }, [load]);

  async function handleCancel() {
    setActionBusy(true);
    setError(null);
    try {
      await api.cancelDelivery(deliveryId);
      await load(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal membatalkan OTP.');
    } finally {
      setActionBusy(false);
    }
  }

  async function handleRetryNotification(notificationId: string) {
    setActionBusy(true);
    setError(null);
    try {
      await api.retryNotification(notificationId);
      await load(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal menjadwalkan ulang notifikasi.');
    } finally {
      setActionBusy(false);
    }
  }

  if (loading && !detail) {
    return (
      <div className="card state-box">
        <span className="spinner" aria-hidden="true" />
        <div style={{ marginTop: 10 }}>Memuat detail pengiriman…</div>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="stack">
        <button type="button" className="btn btn-secondary btn-sm" style={{ width: 'fit-content' }} onClick={() => navigate('/deliveries')}>
          <ArrowLeft size={14} aria-hidden="true" />
          <span>Kembali ke Riwayat</span>
        </button>
        <div className="alert alert-danger" role="alert">
          <span>{error ?? 'Data tidak tersedia.'}</span>
        </div>
      </div>
    );
  }

  const { delivery } = detail;
  const receivedNotif = detail.notifications.find((n) => n.purpose === 'DELIVERY_RECEIVED');
  const effStatus = effectiveStatus(delivery.status, receivedNotif?.status);
  const effMeta = deliveryStatusMeta(effStatus);
  const sourceMeta = completionSourceMeta(delivery.completionSource);
  const isTerminal = TERMINAL_STATUSES.has(delivery.status);

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginBottom: 10 }}
            onClick={() => navigate('/deliveries')}
          >
            <ArrowLeft size={14} aria-hidden="true" />
            <span>Kembali ke Riwayat</span>
          </button>
          <h1 className="page-title">Detail Pengiriman</h1>
          <p className="page-subtitle mono">{delivery.id}</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void load(false)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {delivery.status === 'OTP_ISSUED' && (
            <button
              type="button"
              className="btn btn-danger-outline"
              disabled={actionBusy}
              onClick={() => void handleCancel()}
            >
              <XCircle size={15} aria-hidden="true" />
              <span>Batalkan OTP</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="card stack">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <div className="row">
            <StatusBadge tone={effMeta.tone}>{effMeta.label}</StatusBadge>
            <StatusBadge tone={sourceMeta.tone}>{sourceMeta.label}</StatusBadge>
          </div>
          <span className="field-hint">{effMeta.hint}</span>
        </div>

        <div className="kv-grid">
          <div className="kv-item">
            <div className="kv-label">Device</div>
            <div className="kv-value mono">{delivery.deviceId}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Berat Paket</div>
            <div className="kv-value">{formatWeight(detail.finalWeightGrams ?? delivery.weightGrams)}</div>
            <div className="kv-note">
              Scale: {delivery.scaleState}
              {detail.finalWeightGrams !== null ? ` (final: ${formatWeight(detail.finalWeightGrams)})` : ''}
            </div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Door State (Fisik)</div>
            <div className="kv-value">
              <StatusBadge tone="neutral">{delivery.doorState}</StatusBadge>
            </div>
            <div className="kv-note">{DOOR_UNVERIFIED_LABEL}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Inferensi Solenoid Saat Ini</div>
            <div className="kv-value">
              <StatusBadge tone={inferredDoorTone(delivery.actuatorInferredDoorState)}>
                {delivery.actuatorInferredDoorState}
              </StatusBadge>
            </div>
            <div className="kv-note">{inferredDoorLabel(delivery.actuatorInferredDoorState)}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Inferensi Saat Completion</div>
            <div className="kv-value">
              <StatusBadge
                tone={
                  detail.actuatorInferredDoorStateAtCompletion
                    ? inferredDoorTone(detail.actuatorInferredDoorStateAtCompletion)
                    : 'neutral'
                }
              >
                {detail.actuatorInferredDoorStateAtCompletion ?? '—'}
              </StatusBadge>
            </div>
            <div className="kv-note">
              {detail.actuatorInferredDoorStateAtCompletion
                ? inferredDoorLabel(detail.actuatorInferredDoorStateAtCompletion)
                : 'Belum selesai'}
            </div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Lock Verified</div>
            <div className="kv-value">
              <StatusBadge tone="warning">false · UNVERIFIED</StatusBadge>
            </div>
            <div className="kv-note">{LOCK_UNVERIFIED_LABEL}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Completion Source</div>
            <div className="kv-value">
              <StatusBadge tone={sourceMeta.tone}>{sourceMeta.label}</StatusBadge>
            </div>
            <div className="kv-note">{sourceMeta.detail}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Percobaan OTP</div>
            <div className="kv-value">{detail.otpAttemptCount} kali</div>
            <div className="kv-note">Kode OTP & hash tidak pernah ditampilkan.</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Dibuat</div>
            <div className="kv-value">{formatDateTime(delivery.createdAt)}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Kedaluwarsa OTP</div>
            <div className="kv-value">{formatDateTime(delivery.expiresAt)}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">OTP Digunakan</div>
            <div className="kv-value">{formatDateTime(detail.otpUsedAt)}</div>
          </div>

          <div className="kv-item">
            <div className="kv-label">Akses Diberikan</div>
            <div className="kv-value">{formatDateTime(detail.accessGrantedAt)}</div>
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Notifikasi WhatsApp (Tanpa Payload Sensitif)
          </h2>
          {detail.notifications.length === 0 ? (
            <div className="state-box" style={{ padding: '20px 10px' }}>
              Belum ada notifikasi untuk transaksi ini.
            </div>
          ) : (
            <div className="stack" style={{ gap: 10 }}>
              {detail.notifications.map((n) => (
                <div key={n.id} className="kv-item">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 700 }}>{n.purpose}</span>
                    <StatusBadge tone={notificationStatusMeta(n.status).tone}>{n.status}</StatusBadge>
                  </div>
                  <div className="kv-note" style={{ marginTop: 6 }}>
                    Penerima: {n.recipientMasked} · Retry: {n.retryCount}
                  </div>
                  <div className="kv-note">
                    Dibuat: {formatDateTime(n.createdAt)}
                    {n.sentAt ? ` · Terkirim: ${formatDateTime(n.sentAt)}` : ''}
                  </div>
                  {n.lastError && (
                    <div className="field-error" style={{ marginTop: 4 }}>
                      Error: {n.lastError}
                    </div>
                  )}
                  {(n.status === 'FAILED' || n.status === 'RETRY') && (
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={actionBusy}
                        onClick={() => void handleRetryNotification(n.id)}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>Jadwalkan Retry</span>
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h2 className="card-title" style={{ marginBottom: 12 }}>
            Timeline Event Perangkat (Sanitized)
          </h2>
          {detail.events.length === 0 ? (
            <div className="state-box" style={{ padding: '20px 10px' }}>
              Belum ada event perangkat tercatat.
            </div>
          ) : (
            <div className="timeline">
              {detail.events.map((ev) => (
                <div key={ev.id} className="timeline-item">
                  <span className="timeline-dot" aria-hidden="true" />
                  <div className="timeline-body">
                    <div className="timeline-title mono">{ev.type}</div>
                    <div className="timeline-meta">
                      {formatDateTime(ev.receivedAt)} · {ev.topic}
                      {ev.requestId ? ` · req:${ev.requestId.slice(0, 8)}` : ''}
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
      </div>

      {!isTerminal && (
        <ManualCompletePanel deliveryId={delivery.id} onCompleted={() => void load(false)} />
      )}
    </div>
  );
}
