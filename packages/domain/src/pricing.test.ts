import { describe, expect, it } from 'vitest';
import { priceFor, ruleDays, ruleFor, type PriceRule } from './pricing';

const rule = (r: Partial<PriceRule> & Pick<PriceRule, 'id' | 'price'>): PriceRule => ({
  courtId: null,
  label: r.id,
  days: [],
  date: null,
  fromHour: 0,
  toHour: 24,
  createdAt: '2026-10-01T00:00:00Z',
  ...r,
});
// 2026-11-02 is a Monday, 2026-11-07 a Saturday.
const weekday = rule({ id: 'weekday', days: [1, 2, 3, 4, 5], price: 190000 });
const weekend = rule({ id: 'weekend', days: [0, 6], price: 220000 });
const midday = rule({
  id: 'midday',
  days: [1, 2, 3, 4, 5],
  fromHour: 11,
  toHour: 15,
  price: 120000,
});
const holiday = rule({ id: 'holiday', date: '2026-11-02', price: 250000 });
const courtA = rule({
  id: 'court-a',
  courtId: 'a',
  days: [1],
  fromHour: 18,
  toHour: 21,
  price: 210000,
});

describe('owner price rules', () => {
  const rules = [weekday, weekend, midday, courtA];
  it('falls back to the base price when nothing matches', () => {
    expect(priceFor(150000, [midday], 'a', '2026-11-07', 12)).toBe(150000);
  });
  it('prices weekdays and weekends differently', () => {
    expect(priceFor(150000, rules, 'b', '2026-11-03', 8)).toBe(190000);
    expect(priceFor(150000, rules, 'b', '2026-11-07', 8)).toBe(220000);
  });
  it('lets a narrower hour window win (cheaper midday)', () => {
    expect(priceFor(150000, rules, 'b', '2026-11-03', 12)).toBe(120000);
    expect(priceFor(150000, rules, 'b', '2026-11-03', 15)).toBe(190000);
  });
  it("prefers a court's own rule over a venue-wide one", () => {
    expect(priceFor(150000, rules, 'a', '2026-11-02', 19)).toBe(210000);
    expect(priceFor(150000, rules, 'b', '2026-11-02', 19)).toBe(190000);
  });
  it('lets a holiday date beat every weekday rule', () => {
    expect(ruleFor([...rules, holiday], 'a', '2026-11-02', 19)?.id).toBe('holiday');
    expect(priceFor(150000, [...rules, holiday], 'a', '2026-11-03', 19)).toBe(190000);
  });
  it('lets the newer of two equal rules win', () => {
    const newer = rule({
      ...weekday,
      id: 'newer',
      price: 200000,
      createdAt: '2026-10-20T00:00:00Z',
    });
    expect(priceFor(150000, [weekday, newer], 'a', '2026-11-03', 9)).toBe(200000);
  });
  it('describes when a rule applies', () => {
    expect(ruleDays(weekday)).toBe('Mon–Fri');
    expect(ruleDays(weekend)).toBe('Sat, Sun');
    expect(ruleDays({ days: [1, 3], date: null })).toBe('Mon, Wed');
    expect(ruleDays(holiday)).toBe('2026-11-02');
  });
});
