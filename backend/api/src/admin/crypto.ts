import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  scrypt,
  timingSafeEqual,
} from 'node:crypto';

/** Admin features stay disabled (503) until a dedicated key is configured. */
export function adminKeyConfigured() {
  const value = process.env.ADMIN_ENCRYPTION_KEY;
  return !!value && value.length >= 32 && !value.startsWith('replace-');
}
function derive(purpose: string) {
  if (!adminKeyConfigured()) throw new Error('ADMIN_ENCRYPTION_KEY is not configured');
  return Buffer.from(
    hkdfSync('sha256', process.env.ADMIN_ENCRYPTION_KEY!, 'kheldim-admin', purpose, 32),
  );
}
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
export const keyedHash = (purpose: string, value: string) =>
  createHmac('sha256', derive(purpose)).update(value).digest('hex');
export const newToken = () => randomBytes(32).toString('base64url');
export function sameText(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// OWASP's scrypt minimum (N=2^17, r=8, p=1; ~128 MiB per hash). Staff logins are rare, so the
// cost is affordable. Parameters are stored with each hash so they can be raised later.
const SCRYPT = { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
function derivePassword(password: string, salt: Buffer, params = SCRYPT) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 64, params, (error, key) =>
      error ? reject(error) : resolve(key),
    ),
  );
}
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derivePassword(password, salt);
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}
const DUMMY_HASH = `scrypt$${SCRYPT.N}$8$1$${Buffer.alloc(16).toString('base64')}$${Buffer.alloc(64).toString('base64')}`;
/** Always runs scrypt, even without a stored hash, so unknown emails take the same time. */
export async function verifyPassword(password: string, stored: string | null | undefined) {
  const [scheme, n, r, p, salt, key] = (stored ?? DUMMY_HASH).split('$');
  if (scheme !== 'scrypt' || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derivePassword(password, Buffer.from(salt, 'base64'), {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: SCRYPT.maxmem,
  });
  return !!stored && actual.length === expected.length && timingSafeEqual(actual, expected);
}
/** Length-based policy (NIST 800-63B): long passphrases, no composition rules. */
export function passwordProblem(password: string, email: string) {
  if (password.length < 12) return 'Use at least 12 characters.';
  if (password.length > 128) return 'Use at most 128 characters.';
  if (/^(.)\1+$/.test(password)) return 'Do not repeat a single character.';
  const local = email.split('@')[0]!.toLowerCase();
  if (local.length >= 4 && password.toLowerCase().includes(local))
    return 'Do not include your email address.';
  if (/^(password|kheldim|keldim|admin|qwerty|123456)/i.test(password))
    return 'Choose a less common password.';
  return undefined;
}

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buffer: Buffer) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}
export function fromBase32(text: string) {
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const index = BASE32.indexOf(char);
    if (index < 0) throw new Error('Invalid base32');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
/** RFC 6238 TOTP: HMAC-SHA1, 30 s steps, 6 digits (what common authenticator apps expect). */
export function totp(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = createHmac('sha1', fromBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1]! & 15;
  const code = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return String(code).padStart(6, '0');
}
export const totpStep = (now = Date.now()) => Math.floor(now / 30000);
/** Returns the matching step (±1 for clock drift) so callers can reject replays. */
export function matchTotp(secret: string, code: string, now = Date.now()) {
  if (!/^\d{6}$/.test(code)) return null;
  const current = totpStep(now);
  for (const step of [current, current - 1, current + 1])
    if (sameText(totp(secret, step), code)) return step;
  return null;
}
export const newTotpSecret = () => base32(randomBytes(20));
export function otpauthUri(secret: string, email: string) {
  const label = encodeURIComponent(`Kheldim Admin:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent('Kheldim Admin')}&algorithm=SHA1&digits=6&period=30`;
}

export function encrypt(purpose: string, plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derive(purpose), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${data.toString('base64url')}`;
}
export function decrypt(purpose: string, sealed: string) {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported ciphertext');
  const decipher = createDecipheriv('aes-256-gcm', derive(purpose), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
/** Short-lived signed payloads (MFA challenge, enrollment). Tamper-proof and expiring. */
export function seal(purpose: string, payload: object, ttlMs: number) {
  return encrypt(purpose, JSON.stringify({ ...payload, exp: Date.now() + ttlMs }));
}
export function unseal<T>(purpose: string, sealed: string): T | null {
  try {
    const value = JSON.parse(decrypt(purpose, sealed)) as T & { exp: number };
    return value.exp > Date.now() ? value : null;
  } catch {
    return null;
  }
}
export function recoveryCodes() {
  return Array.from({ length: 10 }, () => {
    const raw = base32(randomBytes(5));
    return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  });
}
export const recoveryDigest = (code: string) =>
  keyedHash(
    'recovery-code',
    code
      .trim()
      .toUpperCase()
      .replace(/[^A-Z2-7]/g, ''),
  );
