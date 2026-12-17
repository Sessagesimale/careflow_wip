import crypto from 'crypto';

export function isValidPinFormat(pin: string): boolean {
  return /^\d{4,6}$/.test(pin);
}

export function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(pin, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

export function normalizeRecoveryPhrase(phrase: string): string {
  return phrase.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function hashRecoveryPhrase(phrase: string): string {
  return hashPin(normalizeRecoveryPhrase(phrase));
}

export function verifyRecoveryPhrase(
  phrase: string,
  storedHash: string | null | undefined
): boolean {
  if (!phrase || !storedHash) return false;
  return verifyPin(normalizeRecoveryPhrase(phrase), storedHash);
}

export function verifyTimingSafeString(candidate: string, expected: string): boolean {
  const a = Buffer.from(candidate);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function randomId(prefix = 'cf'): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}
