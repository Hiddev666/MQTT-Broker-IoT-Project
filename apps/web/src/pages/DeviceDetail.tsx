import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Cpu, RefreshCw, Scale, ShieldAlert } from 'lucide-react';
import { api, ApiClientError, type DeviceDto } from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  DOOR_UNVERIFIED_LABEL,
  LOCK_UNVERIFIED_LABEL,
  formatDateTime,
  formatRelativeTime,
  formatWeight,
  inferredDoorLabel,
  inferredDoorTone,
  liveWeightMeta,
  scaleStateMeta,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

interface DeviceDetailPageProps {
  deviceCodeParam?: string;
}

export function DeviceDetailPage({ deviceCodeParam }: DeviceDetailPageProps) {
  const navigate = useNavigate();
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [device, setDevice] = useState<DeviceDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Calibration state (owner-only)
  const [confirmTareEmpty, setConfirmTareEmpty] = useState(false);
  const [tareBusy, setTareBusy] = useState(false);

  const [factorInput, setFactorInput] = useState('100.085');
  const [confirmFactor, setConfirmFactor] = useState(false);
  const [factorBusy, setFactorBusy] = useState(false);

  const load = useCallback(
    async (showSpinner = false) => {
      if (showSpinner) setLoading(true);
      try {
        const list = await api.listDevices();
        setDevices(list);
        const target = deviceCodeParam
          ? list.find((d) => d.deviceCode === deviceCodeParam || d.id === deviceCodeParam) ?? null
          : list[0] ?? null;
        if (target) {
          const fresh = await api.getDevice(target.deviceCode);
          setDevice(fresh);
          setFactorInput((prev) => (prev === '100.085' || showSpinner ? String(fresh.calibrationFactor) : prev));
        } else {
          setDevice(null);
        }
        setError(null);
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Gagal memuat informasi device.');
      } finally {
        setLoading(false);
      }
    },
    [deviceCodeParam],
  );

  useEffect(() => {
    void load(true);
    const timer = window.setInterval(() => void load(false), 5000);
    return () => window.clearInterval(timer);
  }, [load]);

  async function handleTare(e: FormEvent) {
    e.preventDefault();
    if (!device || !confirmTareEmpty) return;
    setTareBusy(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await api.tareDevice(device.deviceCode);
      setConfirmTareEmpty(false);
      setSuccessMessage(
        `Perintah TARE untuk ${device.deviceCode} berhasil dimasukkan ke outbox (kedaluwarsa 30 detik) dan dicatat ke audit log.`,
      );
      await load(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengirim perintah tare. Pastikan tidak ada transaksi aktif.',
      );
    } finally {
      setTareBusy(false);
    }
  }

  async function handleSetFactor(e: FormEvent) {
    e.preventDefault();
    if (!device || !confirmFactor) return;
    const parsed = Number(factorInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Calibration factor harus berupa angka positif.');
      return;
    }
    setFactorBusy(true);
    setError(null);
    setSuccessMessage(null);
    try {
      await api.setCalibrationFactor(device.deviceCode, parsed);
      setConfirmFactor(false);
      setSuccessMessage(
        `Perintah kalibrasi factor (${parsed}) untuk ${device.deviceCode} berhasil dimasukkan ke outbox dan dicatat ke audit log.`,
      );
      await load(false);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : 'Gagal mengirim perintah kalibrasi. Pastikan tidak ada transaksi aktif.',
      );
    } finally {
      setFactorBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Device & Kalibrasi Timbangan</h1>
          <p className="page-subtitle">
            Status perangkat ESP32, sensor timbangan, dan kontrol kalibrasi/tare khusus owner (ADR-017).
          </p>
        </div>
        <div className="page-actions">
          {devices.length > 1 && (
            <select
              className="select"
              style={{ width: 'auto' }}
              aria-label="Pilih perangkat"
              value={device?.deviceCode ?? ''}
              onChange={(e) => navigate(`/devices/${e.target.value}`)}
            >
              {devices.map((d) => (
                <option key={d.id} value={d.deviceCode}>
                  {d.deviceCode}
                </option>
              ))}
            </select>
          )}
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

      {successMessage && (
        <div className="alert alert-success" role="status">
          <span>{successMessage}</span>
        </div>
      )}

      {loading && !device ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 10 }}>Memuat data device…</div>
        </div>
      ) : !device ? (
        <div className="card state-box">
          <div className="state-title">Device tidak ditemukan</div>
          <div>Pastikan seed perangkat telah dijalankan.</div>
        </div>
      ) : (
        <>
          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Cpu size={20} color="var(--primary)" aria-hidden="true" />
                <div>
                  <h2 className="card-title mono">{device.deviceCode}</h2>
                  <p className="card-description">ID: {device.id}</p>
                </div>
              </div>
              <div className="row">
                <StatusBadge tone={device.connection === 'online' ? 'success' : 'warning'}>
                  {device.connection.toUpperCase()}
                </StatusBadge>
                <StatusBadge tone="info">{device.deviceState}</StatusBadge>
              </div>
            </div>

            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">Firmware Version</div>
                <div className="kv-value mono">{device.firmwareVersion ?? 'Belum melapor'}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Last Seen (Health)</div>
                <div className="kv-value">{formatRelativeTime(device.lastHealthAt)}</div>
                <div className="kv-note">{formatDateTime(device.lastHealthAt)}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Berat Live (gram)</div>
                <div className="kv-value mono">{formatWeight(device.lastWeightGrams)}</div>
                <div className="kv-note" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <StatusBadge tone={scaleStateMeta(device.scaleState).tone}>
                    {device.scaleState}
                  </StatusBadge>
                  <StatusBadge
                    tone={liveWeightMeta(device.lastWeightAt, device.connection).tone}
                    title={device.lastWeightAt ? formatDateTime(device.lastWeightAt) : 'Belum ada pembacaan'}
                  >
                    {liveWeightMeta(device.lastWeightAt, device.connection).label}
                  </StatusBadge>
                  <span>Diperbarui {formatRelativeTime(device.lastWeightAt)}</span>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Scale State (HX711)</div>
                <div className="kv-value">
                  <StatusBadge tone={scaleStateMeta(device.scaleState).tone}>
                    {device.scaleState}
                  </StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Calibration Factor</div>
                <div className="kv-value mono">{device.calibrationFactor}</div>
                <div className="kv-note">Default awal: 100.085 (kapasitas 20.000 g)</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Door State (Fisik)</div>
                <div className="kv-value">
                  <StatusBadge tone="neutral">{device.doorState}</StatusBadge>
                </div>
                <div className="kv-note">{DOOR_UNVERIFIED_LABEL}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Inferensi Solenoid</div>
                <div className="kv-value">
                  <StatusBadge tone={inferredDoorTone(device.actuatorInferredDoorState)}>
                    {device.actuatorInferredDoorState}
                  </StatusBadge>
                </div>
                <div className="kv-note">{inferredDoorLabel(device.actuatorInferredDoorState)}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Lock Verified</div>
                <div className="kv-value">
                  <StatusBadge tone="warning">false · UNVERIFIED</StatusBadge>
                </div>
                <div className="kv-note">{LOCK_UNVERIFIED_LABEL}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Tombol Keypad</div>
                <div className="kv-value">A = Finish · B/C/D = No-op</div>
                <div className="kv-note">Remote unlock hanya untuk uji komponen di menu Component Testing.</div>
              </div>
            </div>
          </div>

          <div className="alert alert-info">
            <ShieldAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              Kalibrasi & Tare hanya dapat dilakukan oleh <strong>OWNER</strong> saat device tidak memiliki transaksi
              aktif. Semua perintah memiliki masa berlaku 30 detik, bersifat non-retained (QoS 1), dan dicatat ke audit
              log.
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Scale size={17} aria-hidden="true" />
                    Tare Timbangan (Zero Offset)
                  </h2>
                  <p className="card-description">Pastikan kotak paket benar-benar kosong sebelum mengirim perintah tare.</p>
                </div>
              </div>

              <form onSubmit={handleTare} className="stack" style={{ gap: 12 }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={confirmTareEmpty}
                    onChange={(e) => setConfirmTareEmpty(e.target.checked)}
                  />
                  <span>Saya mengonfirmasi kotak paket saat ini <strong>kosong</strong> (tidak ada beban).</span>
                </label>
                <div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!confirmTareEmpty || tareBusy}
                  >
                    {tareBusy ? 'Mengirim Perintah…' : 'Kirim Perintah Tare'}
                  </button>
                </div>
              </form>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                    <Scale size={17} aria-hidden="true" />
                    Ubah Calibration Factor HX711
                  </h2>
                  <p className="card-description">Factor awal: <code>100.085</code>. Hanya angka positif yang diizinkan.</p>
                </div>
              </div>

              <form onSubmit={handleSetFactor} className="stack" style={{ gap: 12 }}>
                <div className="field">
                  <label htmlFor="calib-factor">Calibration Factor Baru</label>
                  <input
                    id="calib-factor"
                    type="number"
                    step="0.001"
                    min="0.001"
                    className="input mono"
                    required
                    value={factorInput}
                    onChange={(e) => setFactorInput(e.target.value)}
                  />
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={confirmFactor}
                    onChange={(e) => setConfirmFactor(e.target.checked)}
                  />
                  <span>Saya mengonfirmasi nilai calibration factor baru sudah diuji dengan beban referensi.</span>
                </label>
                <div>
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={!confirmFactor || factorBusy}
                  >
                    {factorBusy ? 'Menyimpan…' : 'Terapkan Factor'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
