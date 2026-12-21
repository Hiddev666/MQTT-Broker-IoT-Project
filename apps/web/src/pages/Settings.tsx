import { useEffect, useState } from 'react';
import { Lock, Settings } from 'lucide-react';
import { api, type SettingsResponse } from '../lib/api.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

export function SettingsPage() {
  const [settings, setSettings] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .settings()
      .then((res) => {
        setSettings(res);
        setError(null);
      })
      .catch(() => setError('Gagal memuat konfigurasi sistem.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Pengaturan Sistem (Read-Only)</h1>
          <p className="page-subtitle">
            Konfigurasi operasional aman yang aktif pada server. Tidak ada secret, password, atau kredensial MQTT yang
            dikirim ke browser.
          </p>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="card state-box">
          <span className="spinner" aria-hidden="true" />
          <div style={{ marginTop: 8 }}>Memuat pengaturan…</div>
        </div>
      ) : settings ? (
        <div className="grid-2">
          <div className="card stack">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Lock size={17} aria-hidden="true" />
              Kebijakan OTP & Akses
            </h2>
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">OTP TTL</div>
                <div className="kv-value">{settings.otpTtlSeconds} detik</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Max Percobaan OTP</div>
                <div className="kv-value">{settings.otpMaxAttempts} kali</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Durasi Lockout</div>
                <div className="kv-value">{settings.otpLockoutSeconds} detik</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Unlock Window</div>
                <div className="kv-value">{settings.unlockWindowSeconds} detik</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">OTP Kurir via WA</div>
                <div className="kv-value">
                  <StatusBadge tone={settings.courierOtpEnabled ? 'success' : 'neutral'}>
                    {settings.courierOtpEnabled ? 'AKTIF' : 'NONAKTIF'}
                  </StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">WA Owner (Masked)</div>
                <div className="kv-value mono">{settings.ownerWhatsappMasked ?? 'Belum diatur'}</div>
              </div>
            </div>
          </div>

          <div className="card stack">
            <h2 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Settings size={17} aria-hidden="true" />
              Timbangan, Hardware & Keamanan
            </h2>
            <div className="kv-grid">
              <div className="kv-item">
                <div className="kv-label">Berat Minimum Paket</div>
                <div className="kv-value">{settings.minPackageWeightGrams} g</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">SCALE_CAPACITY_G</div>
                <div className="kv-value mono">{settings.scaleCapacityGrams} g</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Default Calibration Factor</div>
                <div className="kv-value mono">{settings.calibrationFactor}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">MQTT_WS_PATH</div>
                <div className="kv-value mono">{settings.mqttWsPath}</div>
              </div>
              <div className="kv-item">
                <div className="kv-label">DOOR_STATE_SOURCE</div>
                <div className="kv-value">
                  <StatusBadge tone="warning">{settings.doorStateSource}</StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Q15_RISK_ACCEPTED</div>
                <div className="kv-value">
                  <StatusBadge tone={settings.q15RiskAccepted ? 'warning' : 'neutral'}>
                    {String(settings.q15RiskAccepted)}
                  </StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">FLYBACK_INSTALLED</div>
                <div className="kv-value">
                  <StatusBadge tone={settings.flybackInstalled ? 'success' : 'danger'}>
                    {String(settings.flybackInstalled)}
                  </StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Kalibrasi via Dashboard</div>
                <div className="kv-value">
                  <StatusBadge tone={settings.calibrationViaDashboard ? 'success' : 'neutral'}>
                    {settings.calibrationViaDashboard ? 'DIIZINKAN (OWNER)' : 'NONAKTIF'}
                  </StatusBadge>
                </div>
              </div>
              <div className="kv-item">
                <div className="kv-label">Pemetaan Keypad Firmware</div>
                <div className="kv-value mono">
                  {settings.finishKey} = Finish · {settings.noopKeys.join('/')} = No-op
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
