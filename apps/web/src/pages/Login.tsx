import { useState, type FormEvent } from 'react';
import { Box, Lock } from 'lucide-react';
import { api, ApiClientError, type AuthUser } from '../lib/api.ts';

interface LoginPageProps {
  onSuccess: (user: AuthUser) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.login(email.trim(), password);
      onSuccess(result.user);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 429) {
          setError('Terlalu banyak percobaan login. Silakan tunggu beberapa menit lalu coba lagi.');
        } else {
          setError('Email atau kata sandi tidak valid.');
        }
      } else {
        setError('Tidak dapat menghubungi server. Coba lagi.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-logo" aria-hidden="true">
          <Box size={24} />
        </div>
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em' }}>
          Smart Package Box
        </h1>
        <p style={{ margin: '6px 0 22px', fontSize: 13.5, color: 'var(--text-secondary)' }}>
          Masuk sebagai owner untuk membuat OTP kurir, memantau pengiriman, dan mengelola kalibrasi perangkat.
        </p>

        <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
          <div className="field">
            <label htmlFor="login-email">Email Owner</label>
            <input
              id="login-email"
              name="email"
              type="email"
              className="input"
              autoComplete="username"
              required
              placeholder="owner@smartbox.local"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="login-password">Kata Sandi</label>
            <input
              id="login-password"
              name="password"
              type="password"
              className="input"
              autoComplete="current-password"
              required
              minLength={8}
              placeholder="Minimal 8 karakter"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && (
            <div className="alert alert-danger" role="alert">
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ width: '100%', padding: '10px 14px' }}>
            <Lock size={16} aria-hidden="true" />
            <span>{submitting ? 'Memverifikasi…' : 'Masuk ke Dashboard'}</span>
          </button>
        </form>

        <p style={{ margin: '18px 0 0', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
          Sesi diamankan dengan cookie HttpOnly + proteksi CSRF same-origin. Tidak ada sesi disimpan di localStorage.
        </p>
      </div>
    </div>
  );
}
