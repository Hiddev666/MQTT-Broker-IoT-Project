import { useCallback, useEffect, useState } from 'react';
import { Lock, RefreshCw, ShieldAlert, Unlock, Wrench } from 'lucide-react';
import { api, ApiClientError, type ActuatorTestResponse, type DeviceDto, type SettingsResponse } from '../lib/api.ts';
import {
  DOOR_UNVERIFIED_LABEL,
  LOCK_UNVERIFIED_LABEL,
  formatDateTime,
  formatRelativeTime,
  inferredDoorLabel,
  inferredDoorTone,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

export function ComponentTestingPage() {
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [selectedCode, setSelectedCode] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ActuatorTestResponse | null>(null);
  const [confirmTest, setConfirmTest] = useState(false);
  const [reason, setReason] = useState('');
  const [busyAction, setBusyAction] = useState<'LOCK' | 'UNLOCK' | null>(null);

  const load = useCallback(async (showSpinner: boolean) => {
    if (showSpinner) setLoading(true);
    try {
      const [deviceList, config] = await Promise.all([api.listDevices(), api.settings()]);
      setDevices(deviceList);
      setSettings(config);
      setSelectedCode((current) =>
        deviceList.some((d) => d.deviceCode === current) ? current : (deviceList[0]?.deviceCode ?? ''),
      );
      setError(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal memuat data perangkat.');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
  }, [load]);

  const device = devices.find((d) => d.deviceCode === selectedCode) ?? null;
  const featureEnabled = settings?.actuatorTestViaDashboard ?? false;
  const canActuate = Boolean(device && device.active && device.connection === 'online' && featureEnabled && confirmTest);

  async function sendAction(action: 'LOCK' | 'UNLOCK') {
    if (!device || !canActuate) return;
    const trimmedReason = reason.trim();
    if (trimmedReason && trimmedReason.length < 3) {
      setError('Catatan pengujian minimal 3 karakter jika diisi.');
      return;
    }
    setBusyAction(action);
    setError(null);
    setResult(null);
    try {
      const response = await api.testActuator(device.deviceCode, action, trimmedReason || undefined);
      setResult(response);
      setConfirmTest(false);
      setReason('');
      await load(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal mengirim perintah uji solenoid.');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Component Testing</h1>
          <p className="page-subtitle">
            Pengujian komponen solenoid lock/unlock manual khusus OWNER, terpisah dari alur delivery OTP.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void load(false)}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="alert alert-warning">
        <ShieldAlert size={17} aria-hidden="true" style={{ flexShrink: 0, marginTop: 1 }} />
        <div>
          <strong>Perhatian: aksi ini menggerakkan solenoid secara fisik.</strong> Pastikan area pintu aman,
          tidak ada jari/benda yang terjepit, dan kotak dalam kondisi siap diuji. Sesuai Q15=C, tidak ada
          reed switch: status pintu tetap <code>UNKNOWN</code> dan <code>lockVerified=false</code>. Posisi
          kunci hanya diperkirakan dari perintah solenoid dan harus diverifikasi secara fisik.
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="alert alert-success" role="status">
          <div>
            <strong>
              Perintah {result.action} untuk {result.device.deviceCode} masuk ke MQTT outbox.
            </strong>{' '}
            Command ID: <code>{result.commandId}</code> · berlaku hingga{' '}
            <code>{formatDateTime(result.expiresAt)}</code>.
            <div style={{ marginTop: 4 }}>{result.safetyNote}</div>
          </div>
        </div>
      )}

      {loading && !device ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 10 }}>Memuat data perangkat…</div>
        </div>
      ) : !device ? (
        <div className="card state-box">
          <div className="state-title">Device tidak ditemukan</div>
          <div>Pastikan seed perangkat telah dijalankan.</div>
        </div>
      ) : (
        <>
          <div className="card stack">
            <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Wrench size={20} color="var(--primary)" aria-hidden="true" />
                <div>
                  <h2 className="card-title mono">{device.deviceCode}</h2>
                  <p className="card-description">Target pengujian komponen</p>
                </div>
              </div>
              <div className="row">
                {devices.length > 1 && (
                  <select
                    className="select"
                    style={{ width: 'auto' }}
                    aria-label="Pilih perangkat"
                    value={device.deviceCode}
                    onChange={(e) => {
                      setSelectedCode(e.target.value);
                      setResult(null);
                      setConfirmTest(false);
                    }}
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.deviceCode}>
                        {d.deviceCode}
                      </option>
                    ))}
                  </select>
                )}
                <StatusBadge tone={device.connection === 'online' ? 'success' : 'warning'}>
                  {device.connection.toUpperCase()}
                </StatusBadge>
                <StatusBadge tone="info">{device.deviceState}</StatusBadge>
              </div>
            </div>

            <div className="kv-grid">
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
                <div className="kv-label">Last Seen (Health)</div>
                <div className="kv-value">{formatRelativeTime(device.lastHealthAt)}</div>
                <div className="kv-note">{formatDateTime(device.lastHealthAt)}</div>
              </div>
            </div>
          </div>

          <div className="card stack">
            <div className="card-header">
              <div>
                <h2 className="card-title">Kontrol Solenoid</h2>
                <p className="card-description">
                  Perintah <code>maintenance.actuator-test</code> (QoS 1, non-retained, kedaluwarsa 15 detik)
                  dicatat ke audit log <code>ACTUATOR_TEST</code>. Hanya tersedia saat device online dan tidak
                  ada transaksi aktif.
                </p>
              </div>
            </div>

            {!featureEnabled && (
              <div className="alert alert-danger" role="alert">
                <span>
                  Fitur uji solenoid dinonaktifkan di server (<code>ACTUATOR_TEST_VIA_DASHBOARD=false</code>).
                  Aktifkan pada konfigurasi server untuk menggunakan tombol di bawah.
                </span>
              </div>
            )}

            <div className="field">
              <label htmlFor="actuator-test-reason">Catatan pengujian (opsional)</label>
              <input
                id="actuator-test-reason"
                className="input"
                type="text"
                maxLength={160}
                placeholder="Contoh: uji bench solenoid tanpa paket"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                disabled={busyAction !== null}
              />
              <span className="field-hint">Akan disimpan pada detail audit log (maks. 160 karakter).</span>
            </div>

            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={confirmTest}
                onChange={(e) => setConfirmTest(e.target.checked)}
                disabled={!featureEnabled || device.connection !== 'online' || busyAction !== null}
              />
              <span>
                Saya memastikan area pintu <strong>aman</strong>, tidak ada transaksi delivery aktif, dan
                menyetujui penggerakan solenoid secara fisik untuk pengujian.
              </span>
            </label>

            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canActuate || busyAction !== null}
                onClick={() => void sendAction('LOCK')}
              >
                <Lock size={16} aria-hidden="true" />
                <span>{busyAction === 'LOCK' ? 'Mengirim LOCK…' : 'Lock Solenoid'}</span>
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={!canActuate || busyAction !== null}
                onClick={() => void sendAction('UNLOCK')}
              >
                <Unlock size={16} aria-hidden="true" />
                <span>{busyAction === 'UNLOCK' ? 'Mengirim UNLOCK…' : 'Unlock Solenoid'}</span>
              </button>
            </div>

            <p className="field-hint" style={{ margin: 0 }}>
              Perangkat hanya akan bergerak jika firmware mendukung perintah{' '}
              <code>maintenance.actuator-test</code> dan gate keselamatan perangkat
              (<code>SMARTBOX_Q15_RISK_ACCEPTED</code>, <code>SMARTBOX_FLYBACK_INSTALLED</code>,{' '}
              <code>SMARTBOX_ALLOW_PHYSICAL_UNLOCK_FLOW</code>) telah diaktifkan dengan aman.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
