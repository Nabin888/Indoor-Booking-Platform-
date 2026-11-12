import { z } from 'zod';

/**
 * Player and venue account passwords: shown as a live checklist on every sign-up screen.
 * `short` is the compact chip text for phone screens.
 */
export const PASSWORD_RULES = [
  {
    id: 'length',
    label: 'At least 8 characters',
    short: '8+ characters',
    test: (p: string) => p.length >= 8,
  },
  {
    id: 'upper',
    label: 'An uppercase letter (A–Z)',
    short: 'A–Z',
    test: (p: string) => /[A-Z]/.test(p),
  },
  {
    id: 'lower',
    label: 'A lowercase letter (a–z)',
    short: 'a–z',
    test: (p: string) => /[a-z]/.test(p),
  },
  { id: 'number', label: 'A number (0–9)', short: '0–9', test: (p: string) => /\d/.test(p) },
  {
    id: 'symbol',
    label: 'A symbol (e.g. ! @ # $ %)',
    short: 'Symbol ! @ #',
    test: (p: string) => /[^A-Za-z0-9\s]/.test(p),
  },
] as const;

export const passwordProblems = (password: string) =>
  PASSWORD_RULES.filter((r) => !r.test(password)).map((r) => r.label);

export const userPasswordSchema = z
  .string()
  .max(128, 'Use at most 128 characters')
  .superRefine((p, ctx) => {
    const missing = passwordProblems(p);
    if (missing.length)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Password needs: ${missing.join(', ')}`,
      });
  });
