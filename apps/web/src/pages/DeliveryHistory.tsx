import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { api, type DeliveryDto, type DeviceDto } from '../lib/api.ts';
import { useNavigate } from '../lib/router.ts';
import {
  completionSourceMeta,
  deliveryStatusMeta,
  formatDateTime,
  formatWeight,
  inferredDoorTone,
  type DeliveryStatus,
} from '../lib/status.ts';
import { StatusBadge } from '../components/StatusBadge.tsx';

const STATUS_OPTIONS: DeliveryStatus[] = [
  'OTP_ISSUED',
  'ACCESS_GRANTED',
  'DOOR_OPEN',
  'FINISH_REQUESTED',
  'WAITING_DOOR_CLOSE',
  'LOCKING',
  'COMPLETED',
  'EXPIRED',
  'CANCELLED',
  'LOCKED_OUT',
  'ACCESS_TIMEOUT',
  'LOCK_FAILED',
  'FAILED',
];

const PAGE_SIZE = 15;

export function DeliveryHistoryPage() {
  const navigate = useNavigate();
  const [devices, setDevices] = useState<DeviceDto[]>([]);
  const [items, setItems] = useState<DeliveryDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | ''>('');
  const [deviceFilter, setDeviceFilter] = useState('');
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listDevices().then(setDevices).catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listDeliveries({
        page,
        pageSize: PAGE_SIZE,
        status: statusFilter || undefined,
        deviceId: deviceFilter || undefined,
        from: fromFilter || undefined,
        to: toFilter || undefined,
      });
      setItems(res.items);
      setTotal(res.total);
      setError(null);
    } catch {
      setError('Gagal memuat riwayat delivery.');
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, deviceFilter, fromFilter, toFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  function resetFilters() {
    setStatusFilter('');
    setDeviceFilter('');
    setFromFilter('');
    setToFilter('');
    setPage(1);
  }

  return (
    <div className="stack">
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <h1 className="page-title">Riwayat Delivery</h1>
          <p className="page-subtitle">
            Semua transaksi pengiriman. Kode OTP dan hash OTP tidak pernah disimpan atau ditampilkan di riwayat.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="card card-compact">
        <div className="filter-bar">
          <div className="field">
            <label htmlFor="filter-status">Status</label>
            <select
              id="filter-status"
              className="select"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as DeliveryStatus | '');
                setPage(1);
              }}
            >
              <option value="">Semua status</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-device">Device</label>
            <select
              id="filter-device"
              className="select"
              value={deviceFilter}
              onChange={(e) => {
                setDeviceFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">Semua device</option>
              {devices.map((d) => (
                <option key={d.id} value={d.deviceCode}>
                  {d.deviceCode}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-from">Dari Tanggal</label>
            <input
              id="filter-from"
              type="date"
              className="input"
              value={fromFilter}
              onChange={(e) => {
                setFromFilter(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div className="field">
            <label htmlFor="filter-to">Sampai Tanggal</label>
            <input
              id="filter-to"
              type="date"
              className="input"
              value={toFilter}
              onChange={(e) => {
                setToFilter(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <div>
            <button type="button" className="btn btn-secondary" onClick={resetFilters}>
              Reset Filter
            </button>
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span>{error}</span>
        </div>
      )}

      <div className="card">
        {loading ? (
          <div className="state-box">
            <span className="spinner" aria-hidden="true" />
            <div style={{ marginTop: 8 }}>Memuat riwayat…</div>
          </div>
        ) : items.length === 0 ? (
          <div className="state-box">
            <div className="state-title">Tidak ada transaksi ditemukan</div>
            <div>Ubah filter atau buat OTP pengiriman baru.</div>
          </div>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Device</th>
                    <th>Status</th>
                    <th>Door (Fisik)</th>
                    <th>Solenoid (Inferensi)</th>
                    <th>Completion Source</th>
                    <th>Lock Verified</th>
                    <th>Berat</th>
                    <th>Dibuat</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {items.map((d) => {
                    const meta = deliveryStatusMeta(d.status);
                    const sourceMeta = completionSourceMeta(d.completionSource);
                    return (
                      <tr key={d.id}>
                        <td className="mono">{d.id.slice(0, 8)}…</td>
                        <td className="mono">{d.deviceId}</td>
                        <td>
                          <StatusBadge tone={meta.tone} title={meta.hint}>
                            {d.status}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge tone="neutral" title="Tanpa reed switch">
                            {d.doorState}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge tone={inferredDoorTone(d.actuatorInferredDoorState)}>
                            {d.actuatorInferredDoorState}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge tone={sourceMeta.tone} title={sourceMeta.detail}>
                            {sourceMeta.label}
                          </StatusBadge>
                        </td>
                        <td>
                          <StatusBadge tone="warning" title="Tanpa sensor bolt">
                            UNVERIFIED
                          </StatusBadge>
                        </td>
                        <td>{formatWeight(d.weightGrams)}</td>
                        <td style={{ whiteSpace: 'nowrap' }}>{formatDateTime(d.createdAt)}</td>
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

            <div className="pagination">
              <span>
                Menampilkan {items.length} dari {total} transaksi (Halaman {page} / {totalPages})
              </span>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                  <span>Sebelumnya</span>
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  <span>Berikutnya</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
