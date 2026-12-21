import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  scryptSync,
  timingSafeEqual,
} from 'node:crypto';

export function uuid(): string {
  return randomUUID();
}

export function randomToken(byteLength = 32): string {
  return randomBytes(byteLength).toString('base64url');
}

export function generateOtpCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function hashOtp(code: string, secret: string, deliveryId: string): string {
  return createHmac('sha256', secret)
    .update(`smartbox/v1/otp/${deliveryId}/${code}`)
    .digest('hex');
}

export function safeEqualHex(expected: string, candidate: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(expected) || !/^[0-9a-f]{64}$/i.test(candidate)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(candidate, 'hex'));
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function deriveCipherKey(secret: string): Buffer {
  return scryptSync(secret, 'smartbox-phase3-otp-courier-outbox', 32);
}

export interface EncryptedValue {
  ciphertext: string;
  iv: string;
  authTag: string;
}

export function encryptText(plaintext: string, secret: string): EncryptedValue {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveCipherKey(secret), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);

  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    authTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptText(value: EncryptedValue, secret: string): string {
  const decipher = createDecipheriv('aes-256-gcm', deriveCipherKey(secret), Buffer.from(value.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(value.authTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(value.ciphertext, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

export function hmacHex(secret: string, value: string): string {
  return createHmac('sha256', secret).update(value).digest('hex');
}

export function safeEqualString(expected: string, candidate: string): boolean {
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const candidateBuffer = Buffer.from(candidate, 'utf8');
  if (expectedBuffer.length !== candidateBuffer.length) return false;
  return timingSafeEqual(expectedBuffer, candidateBuffer);
}
