import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  base32,
  decrypt,
  encrypt,
  hashPassword,
  matchTotp,
  passwordProblem,
  recoveryCodes,
  recoveryDigest,
  seal,
  totp,
  unseal,
  verifyPassword,
} from './crypto';

beforeAll(() => vi.stubEnv('ADMIN_ENCRYPTION_KEY', 'test-only-admin-encryption-key-0123456789'));
afterAll(() => vi.unstubAllEnvs());

describe('TOTP (RFC 6238 SHA-1 vectors)', () => {
  const secret = base32(Buffer.from('12345678901234567890'));
  it('matches the published test vectors (last 6 digits)', () => {
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(totp(secret, Math.floor(59 / 30))).toBe('287082');
    expect(totp(secret, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totp(secret, Math.floor(2000000000 / 30))).toBe('279037');
  });
  it('accepts one step of clock drift and nothing wider', () => {
    const now = 1111111109 * 1000;
    expect(matchTotp(secret, '081804', now)).toBe(Math.floor(1111111109 / 30));
    expect(matchTotp(secret, '081804', now + 30000)).not.toBeNull();
    expect(matchTotp(secret, '081804', now + 90000)).toBeNull();
    expect(matchTotp(secret, '12345', now)).toBeNull();
    expect(matchTotp(secret, 'abcdef', now)).toBeNull();
  });
});

describe('passwords', () => {
  it('verifies only the original password', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored.startsWith('scrypt$131072$8$1$')).toBe(true);
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(await verifyPassword('correct horse battery stapler', stored)).toBe(false);
    // Unknown accounts still pay the hashing cost and never verify.
    expect(await verifyPassword('anything', null)).toBe(false);
  }, 20000);
  it('applies a length-first policy', () => {
    expect(passwordProblem('short', 'ops@kheldim.com.np')).toMatch(/12/);
    expect(passwordProblem('aaaaaaaaaaaaaa', 'ops@kheldim.com.np')).toBeTruthy();
    expect(passwordProblem('my-ops-password-2026', 'ops-team@kheldim.com.np')).toBeUndefined();
    expect(passwordProblem('ops-team is my password', 'ops-team@kheldim.com.np')).toMatch(/email/);
    expect(passwordProblem('Password1234567', 'a@b.co')).toMatch(/common/);
  });
});

describe('sealed values', () => {
  it('round-trips and detects tampering', () => {
    const sealed = encrypt('mfa-secret', 'JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decrypt('mfa-secret', sealed)).toBe('JBSWY3DPEHPK3PXP');
    const parts = sealed.split('.');
    parts[3] = parts[3]!.slice(0, -2) + (parts[3]!.endsWith('A') ? 'BB' : 'AA');
    expect(() => decrypt('mfa-secret', parts.join('.'))).toThrow();
    // A value sealed for one purpose cannot be replayed as another.
    expect(() => decrypt('mfa-enrollment', sealed)).toThrow();
  });
  it('expires challenges', () => {
    vi.useFakeTimers();
    try {
      const token = seal('mfa-challenge', { adminId: 'a' }, 1000);
      expect(unseal<{ adminId: string }>('mfa-challenge', token)?.adminId).toBe('a');
      vi.advanceTimersByTime(1001);
      expect(unseal('mfa-challenge', token)).toBeNull();
      expect(unseal('mfa-challenge', 'garbage')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
  it('issues distinct recovery codes whose digests ignore formatting', () => {
    const codes = recoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(recoveryDigest(codes[0]!.toLowerCase())).toBe(recoveryDigest(codes[0]!));
    expect(recoveryDigest(codes[0]!.replace('-', ''))).toBe(recoveryDigest(codes[0]!));
  });
});
