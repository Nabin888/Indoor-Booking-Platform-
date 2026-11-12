import { describe, expect, it } from 'vitest';
import { passwordProblems, registerStartSchema } from './index';

describe('account passwords', () => {
  it('needs 8+ characters with upper, lower, number and symbol', () => {
    expect(passwordProblems('Futsal#26')).toEqual([]);
    expect(passwordProblems('short1!')).toEqual([
      'At least 8 characters',
      'An uppercase letter (A–Z)',
    ]);
    expect(passwordProblems('Password123')).toEqual(['A symbol (e.g. ! @ # $ %)']);
  });
  it('rejects a weak password when creating an account', () => {
    const base = { phone: '9801234567', name: 'Asha' };
    expect(registerStartSchema.safeParse({ ...base, password: 'password' }).success).toBe(false);
    expect(registerStartSchema.safeParse({ ...base, password: 'Futsal#2026' }).data).toMatchObject({
      phone: '+9779801234567',
    });
  });
});
