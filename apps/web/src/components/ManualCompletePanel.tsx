import { useState, type FormEvent } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api, ApiClientError } from '../lib/api.ts';

interface ManualCompletePanelProps {
  deliveryId: string;
  onCompleted: () => void;
}

export function ManualCompletePanel({ deliveryId, onCompleted }: ManualCompletePanelProps) {
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!confirmed) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.manualCompleteDelivery(deliveryId, reason);
      setConfirmed(false);
      setReason('');
      onCompleted();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Gagal menyelesaikan transaksi secara manual.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ borderColor: 'var(--warning-border)', background: '#fffdf5' }}>
      <div className="card-header" style={{ marginBottom: 10 }}>
        <div>
          <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 7, color: 'var(--warning)' }}>
            <AlertTriangle size={17} aria-hidden="true" />
            Fallback Recovery — Konfirmasi Manual Owner
          </h3>
          <p className="card-description">
            Bukan jalur utama Q15=C. Gunakan hanya jika Anda sudah memverifikasi fisik bahwa paket berada di dalam kotak dan pintu terkunci.
            Sumber penyelesaian akan tercatat sebagai <strong>MANUAL_ADMIN</strong> dan <strong>dikonfirmasi manual</strong>.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="stack" style={{ gap: 12 }}>
        <div className="field">
          <label htmlFor={`manual-reason-${deliveryId}`}>Alasan recovery (opsional)</label>
          <input
            id={`manual-reason-${deliveryId}`}
            type="text"
            className="input"
            maxLength={160}
            placeholder="Contoh: Paket sudah di dalam box, event finish terputus"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <span className="field-hint">Minimal 3 karakter jika diisi (maks. 160). Akan dicatat ke audit log.</span>
        </div>

        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>
            Saya sudah memeriksa fisik bahwa paket diterima di dalam kotak dan pintu tertutup. Tandai sebagai{' '}
            <strong>dikonfirmasi manual (MANUAL_ADMIN)</strong>.
          </span>
        </label>

        {error && (
          <div className="alert alert-danger" role="alert">
            <span>{error}</span>
          </div>
        )}

        <div>
          <button
            type="submit"
            className="btn btn-warning-outline"
            disabled={!confirmed || submitting || (reason.trim().length > 0 && reason.trim().length < 3)}
          >
            {submitting ? 'Memproses…' : 'Tandai paket diterima (konfirmasi manual)'}
          </button>
        </div>
      </form>
    </div>
  );
}
