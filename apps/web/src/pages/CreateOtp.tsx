import { useEffect, useState, type FormEvent } from 'react';
import { Check, Clock, Copy, Info, KeyRound, ShieldAlert, XCircle } from 'lucide-react';
import {
  api,
  ApiClientError,
  type CreateDeliveryResponse,
  type DeviceDto,
  type NotificationDetailItem,
} from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  deliveryStatusMeta,
  formatCountdown,
  formatDateTime,
  isValidE164,
  notificationStatusMeta,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

export function CreateOtpPage() {
  const navigate = useNavigate();
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [selectedDevice, setSelectedDevice] = useState('');
  const [courierNumber, setCourierNumber] = useState('');
  const [loadingDevices, setLoadingDevices] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);

  // OTP is stored ONLY in component memory; cleared on refresh or unmount.
  const [created, setCreated] = useState<CreateDeliveryResponse | null>(null);
  const [otpNotification, setOtpNotification] = useState<NotificationDetailItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  useEffect(() => {
    let active = true;
    api
      .listDevices()
      .then((list) => {
        if (!active) return;
        setDevices(list);
        if (list[0]) setSelectedDevice(list[0].deviceCode);
      })
      .catch(() => {
        if (!active) return;
        setError('Gagal memuat daftar device.');
      })
      .finally(() => {
        if (active) setLoadingDevices(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Live countdown timer from expiresAt
  useEffect(() => {
    if (!created?.expiresAt) return;
    const expiryMs = Date.parse(created.expiresAt);
    const update = () => {
      setRemainingSec(Math.max(0, Math.floor((expiryMs - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [created?.expiresAt]);

  // Poll delivery status & OTP_COURIER notification status
  useEffect(() => {
    if (!created) return;
    let active = true;
    const poll = async () => {
      try {
        const timeline = await api.getDeliveryTimeline(created.id);
        if (!active) return;
        setCreated((prev) => (prev ? { ...prev, ...timeline.delivery } : prev));
        const notif = timeline.notifications.find((n) => n.purpose === 'OTP_COURIER') ?? null;
        setOtpNotification(notif);
      } catch {
        // Ignore transient poll errors; keep OTP visible in memory until unmount.
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [created?.id]);

  // Clear sensitive OTP from memory on unmount
  useEffect(() => {
    return () => {
      setCreated(null);
    };
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNumberError(null);

    const trimmedNumber = courierNumber.trim();
    if (trimmedNumber && !isValidE164(trimmedNumber)) {
      setNumberError('Nomor WhatsApp kurir harus format E.164 valid, contoh: +6281234567890 atau 6281234567890.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await api.createDelivery({
        deviceId: selectedDevice,
        courierWhatsappNumber: trimmedNumber || undefined,
      });
      setCreated(result);
      setOtpNotification(null);
      setCopied(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal membuat OTP baru.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopy() {
    if (!created?.otpCode) return;
    try {
      await navigator.clipboard.writeText(created.otpCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Gagal menyalin ke clipboard. Salin kode secara manual.');
    }
  }

  async function handleCancel() {
    if (!created || created.status !== 'OTP_ISSUED') return;
    setCancelling(true);
    setError(null);
    try {
      const updated = await api.cancelDelivery(created.id);
      setCreated((prev) => (prev ? { ...prev, ...updated } : prev));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal membatalkan OTP.');
    } finally {
      setCancelling(false);
    }
  }

  const deviceObj = devices.find((d) => d.deviceCode === selectedDevice);

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Buat OTP Pengiriman</h1>
          <p className="page-subtitle">
            Terbitkan kode OTP 6 digit satu kali untuk kurir. Kode hanya ditampilkan sekali di layar ini.
          </p>
        </div>
      </div>

      {!created ? (
        <div className="card">
          {loadingDevices ? (
            <div className="state-box">
              <span className="spinner" aria-hidden="true" />
              <div style={{ marginTop: 8 }}>Memuat daftar device…</div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="stack">
              <div className="field">
                <label htmlFor="otp-device">Pilih Device</label>
                <select
                  id="otp-device"
                  className="select"
                  value={selectedDevice}
                  onChange={(e) => setSelectedDevice(e.target.value)}
                  required
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.deviceCode}>
                      {d.deviceCode} — {d.connection.toUpperCase()} ({d.deviceState})
                    </option>
                  ))}
                </select>
                {deviceObj && (
                  <span className="field-hint">
                    Konfirmasi target: <strong className="mono">{deviceObj.deviceCode}</strong> · Scale:{' '}
                    <strong>{deviceObj.scaleState}</strong> · Status:{' '}
                    <strong>{deviceObj.connection.toUpperCase()}</strong>
                  </span>
                )}
              </div>

              <div className="field">
                <label htmlFor="courier-wa">Nomor WhatsApp Kurir (Opsional, format E.164)</label>
                <input
                  id="courier-wa"
                  type="tel"
                  className="input mono"
                  placeholder="+6281234567890"
                  value={courierNumber}
                  onChange={(e) => {
                    setCourierNumber(e.target.value);
                    if (numberError) setNumberError(null);
                  }}
                />
                {numberError ? (
                  <span className="field-error" role="alert">
                    {numberError}
                  </span>
                ) : (
                  <span className="field-hint">
                    {courierNumber.trim()
                      ? `OTP akan dienkripsi ke outbox OTP_COURIER untuk dikirim ke ${courierNumber.trim()}. Jika pengiriman WA gagal, sampaikan kode secara manual kepada kurir.`
                      : 'Biarkan kosong jika ingin menyampaikan kode OTP secara manual kepada kurir.'}
                  </span>
                )}
              </div>

              <div className="alert alert-info">
                <Info size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                <div>
                  <strong>Kode hanya dapat digunakan satu kali.</strong> Membuat OTP baru akan membatalkan OTP lama yang
                  masih berstatus <code>OTP_ISSUED</code> pada device yang sama.
                </div>
              </div>

              {error && (
                <div className="alert alert-danger" role="alert">
                  <span>{error}</span>
                </div>
              )}

              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={submitting || !selectedDevice}>
                  <KeyRound size={16} aria-hidden="true" />
                  <span>{submitting ? 'Membuat OTP…' : 'Terbitkan OTP 6 Digit'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      ) : (
        <div className="stack">
          <div className="otp-panel" role="region" aria-label="Kode OTP sekali tampil" aria-live="polite">
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>
              Kode OTP untuk device <span className="mono">{created.deviceId}</span>
            </div>
            <div className="otp-digits" data-testid="otp-code-once">
              {created.otpCode}
            </div>
            <div className="row" style={{ justifyContent: 'center', marginBottom: 14 }}>
              <span className="otp-countdown">
                <Clock size={15} aria-hidden="true" />
                <span>{remainingSec > 0 ? formatCountdown(remainingSec) : 'KEDALUWARSA'}</span>
              </span>
              <StatusBadge tone={deliveryStatusMeta(created.status).tone}>
                {deliveryStatusMeta(created.status).label}
              </StatusBadge>
            </div>
            <div className="row" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={() => void handleCopy()}>
                {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                <span>{copied ? 'Tersalin!' : 'Salin Kode OTP'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => navigate(`/deliveries/${created.id}`)}
              >
                Lihat Detail Transaksi
              </button>
              {created.status === 'OTP_ISSUED' && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={cancelling}
                  onClick={() => void handleCancel()}
                >
                  <XCircle size={15} aria-hidden="true" />
                  <span>{cancelling ? 'Membatalkan…' : 'Batalkan OTP'}</span>
                </button>
              )}
            </div>
            <p style={{ margin: '14px 0 0', fontSize: 12.5, color: 'var(--text-secondary)' }}>
              <strong>Kode hanya dapat digunakan satu kali.</strong> Jangan refresh halaman sebelum menyalin — setelah
              refresh, kode OTP tidak dapat ditampilkan ulang.
            </p>
          </div>

          <div className="card">
            <h2 className="card-title" style={{ marginBottom: 12 }}>
              Status Pengiriman OTP ke WhatsApp Kurir (OTP_COURIER)
            </h2>
            {otpNotification ? (
              <div className="stack" style={{ gap: 10 }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>Penerima: {otpNotification.recipientMasked}</div>
                    <div className="field-hint">
                      Dibuat: {formatDateTime(otpNotification.createdAt)} · Retry: {otpNotification.retryCount}
                    </div>
                  </div>
                  <StatusBadge tone={notificationStatusMeta(otpNotification.status).tone}>
                    {otpNotification.status}
                  </StatusBadge>
                </div>
                {otpNotification.status === 'FAILED' && (
                  <div className="alert alert-warning" role="alert">
                    <ShieldAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Pengiriman WhatsApp gagal. <strong>Sampaikan kode ini manual kepada kurir.</strong>
                    </span>
                  </div>
                )}
                {(otpNotification.status === 'PENDING' || otpNotification.status === 'RETRY') && (
                  <div className="alert alert-info">
                    <Info size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                    <span>
                      Pesan masih berada di antrean outbox ({otpNotification.status}). Jika worker WhatsApp belum aktif,{' '}
                      <strong>sampaikan kode ini manual kepada kurir.</strong>
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="alert alert-info">
                <Info size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
                <span>
                  Tidak ada nomor WhatsApp kurir yang didaftarkan pada transaksi ini.{' '}
                  <strong>Sampaikan kode ini manual kepada kurir.</strong>
                </span>
              </div>
            )}
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              <span>{error}</span>
            </div>
          )}

          <div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setCreated(null);
                setOtpNotification(null);
                setCourierNumber('');
                setCopied(false);
              }}
            >
              Selesai / Buat OTP Lain
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
