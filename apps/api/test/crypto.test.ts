import { describe, expect, it } from 'vitest';
import {
  decryptText,
  encryptText,
  generateOtpCode,
  hashOtp,
  safeEqualHex,
  sha256Hex,
} from '../src/domain/crypto.js';

describe('domain crypto', () => {
  it('generates six-digit numeric OTP codes', () => {
    for (let index = 0; index < 50; index += 1) {
      expect(generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it('hashes OTP with delivery-bound HMAC and compares in constant time', () => {
    const secret = 'secret-with-sufficient-length';
    const deliveryId = '11111111-1111-4111-8111-111111111111';
    const hash = hashOtp('000123', secret, deliveryId);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain('000123');
    expect(hash).toBe(hashOtp('000123', secret, deliveryId));
    expect(hash).not.toBe(hashOtp('000124', secret, deliveryId));
    expect(hash).not.toBe(hashOtp('000123', secret, '22222222-2222-4222-8222-222222222222'));
    expect(safeEqualHex(hash, hashOtp('000123', secret, deliveryId))).toBe(true);
    expect(safeEqualHex(hash, hashOtp('000124', secret, deliveryId))).toBe(false);
  });

  it('encrypts courier OTP payload without storing plaintext', () => {
    const plaintext = 'Smart Package Box OTP: 000007. Jangan bagikan kode ini.';
    const encrypted = encryptText(plaintext, 'cipher-key-with-sufficient-length');

    expect(encrypted.ciphertext).not.toContain('000007');
    expect(encrypted.iv).toHaveLength(16);
    expect(encrypted.authTag).toHaveLength(24);
    expect(decryptText(encrypted, 'cipher-key-with-sufficient-length')).toBe(plaintext);
    expect(() => decryptText(encrypted, 'wrong-key-with-sufficient-length')).toThrow();
  });

  it('hashes session tokens with SHA-256', () => {
    expect(sha256Hex('token')).toBe(
      '3c469e9d6c5875d37a43f353d4f88e61fcf812c66eee3457465a40b0da4153e0',
    );
  });
});
