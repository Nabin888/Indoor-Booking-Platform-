import { describe, expect, it } from 'vitest';
import {
  bookingDateLabel,
  courtPrototypeReducer as reduce,
  formatNpr,
  groupedTimeRanges,
  initialCourtPrototype,
  prototypeSlots,
  prototypeTotals,
  selectedSlots,
  slotRange,
  type CourtPrototype,
} from './court-prototype';
const day = '2026-10-26';
const now = new Date('2026-10-25T23:00:00Z'); // 4:45 AM in Kathmandu
const slots = prototypeSlots('court-2', day, day, now);
const initial = () => initialCourtPrototype(day, day, null, now);
const toggle = (state: CourtPrototype, hour: number) => reduce(state, { type: 'slot', hour, now });
const selection = (state: CourtPrototype) =>
  selectedSlots(state, prototypeSlots(state.courtId, state.date, state.referenceDate, now));
describe('independent local hourly selections', () => {
  it('has exactly 15 full-hour slots and unambiguous noon/closing labels', () => {
    expect(slots.map((s) => s.hour)).toEqual(Array.from({ length: 15 }, (_, i) => i + 6));
    expect(slotRange(6)).toBe('6–7 AM');
    expect(slotRange(11)).toBe('11 AM–12 PM');
    expect(slotRange(12)).toBe('12–1 PM');
    expect(slotRange(20)).toBe('8–9 PM');
  });
  it('toggles three or more independent hours without replacing selections or filling gaps', () => {
    let state = toggle(toggle(toggle(initial(), 6), 8), 11);
    expect(state.hours).toEqual([6, 8, 11]);
    expect(selection(state).map((s) => s.hour)).toEqual([6, 8, 11]);
    state = toggle(state, 8);
    expect(state.hours).toEqual([6, 11]);
    state = toggle(state, 6);
    state = toggle(state, 11);
    expect(state.hours).toEqual([]);
  });
  it('groups consecutive runs and never labels an unselected gap as booked', () => {
    expect(groupedTimeRanges([20, 18, 19])).toBe('6–9 PM');
    expect(groupedTimeRanges([6, 8])).toBe('6–7 AM, 8–9 AM');
    expect(groupedTimeRanges([6, 7, 9, 10, 11, 18, 19, 20])).toBe('6–8 AM, 9 AM–12 PM, 6–9 PM');
    expect(groupedTimeRanges([8, 6, 8])).toBe('6–7 AM, 8–9 AM');
  });
  it('supports selections on both sides of a booked hour', () => {
    const state = toggle(toggle(initial(), 11), 13);
    expect(state.hours).toEqual([11, 13]);
    expect(groupedTimeRanges(state.hours)).toBe('11 AM–12 PM, 1–2 PM');
    const blocked = toggle(state, 12);
    expect(blocked.hours).toEqual([11, 13]);
    expect(blocked.notice).toContain('booked');
  });
  it('calculates the three-evening-hour example exactly', () => {
    const state = [18, 19, 20].reduce(toggle, initial());
    expect(prototypeTotals(selection(state), state.quantities)).toEqual({
      court: 610000,
      gear: 0,
      total: 610000,
      advance: 48800,
      remaining: 561200,
    });
  });
  it('sums mixed rates and per-booking gear quantities, with exact 8% and remainder', () => {
    let state = toggle(toggle(initial(), 8), 11);
    state = reduce(state, { type: 'gear', id: 'boots', change: 2 });
    state = reduce(state, { type: 'gear', id: 'socks', change: 1 });
    const totals = prototypeTotals(selection(state), state.quantities);
    expect(totals).toEqual({
      court: 270000,
      gear: 48000,
      total: 318000,
      advance: 25440,
      remaining: 292560,
    });
    expect(formatNpr(totals.advance)).toBe('NPR 254.40');
    expect(totals.advance + totals.remaining).toBe(totals.total);
    state = reduce(state, { type: 'gear', id: 'boots', change: -1 });
    expect(prototypeTotals(selection(state), state.quantities).total).toBe(298000);
  });
  it('rounds odd paisa once and derives remaining by subtraction', () => {
    const totals = prototypeTotals([{ ...slots[0]!, price: 120013 }], initial().quantities);
    expect(totals.advance).toBe(9601);
    expect(totals.remaining).toBe(110412);
    expect(totals.advance + totals.remaining).toBe(totals.total);
  });
  it('keeps still-valid selections and explains removed hours on court/date changes', () => {
    const state = toggle(toggle(initial(), 6), 8);
    const court = reduce(state, { type: 'court', id: 'court-1', now });
    expect(court.hours).toEqual([6]);
    expect(court.notice).toContain('Removed 8–9 AM');
    expect(court.notice).toContain('Other selected hours are kept');
    const date = reduce(state, { type: 'date', date: '2026-10-27', now });
    expect(date.hours).toEqual([6]);
    expect(date.notice).toContain('Removed 8–9 AM');
  });
  it('clears all unavailable hours and never restores them implicitly', () => {
    const state = toggle(initial(), 8);
    const next = reduce(state, { type: 'court', id: 'court-1', now });
    expect(next.hours).toEqual([]);
    expect(next.notice).toContain('Choose another time');
    expect(reduce(next, { type: 'court', id: 'court-2', now }).hours).toEqual([]);
  });
  it('blocks elapsed and started slots using Nepal time, including midnight', () => {
    const at630 = new Date('2026-10-26T00:45:00Z');
    const current = prototypeSlots('court-2', day, day, at630);
    expect(current.find((s) => s.hour === 6)?.status).toBe('elapsed');
    expect(current.find((s) => s.hour === 7)?.available).toBe(true);
    expect(reduce(initial(), { type: 'slot', hour: 6, now: at630 }).hours).toEqual([]);
    const tomorrow = prototypeSlots('court-2', '2026-10-27', day, new Date('2026-10-26T18:15:00Z'));
    expect(tomorrow.find((s) => s.hour === 6)?.available).toBe(true);
  });
  it('revalidates as the clock passes a selected slot start', () => {
    const state = toggle(toggle(initial(), 6), 8);
    const next = reduce(state, { type: 'refresh', now: new Date('2026-10-26T00:15:00Z') });
    expect(next.hours).toEqual([8]);
    expect(next.notice).toContain('Removed 6–7 AM');
  });
  it('adds Today only for the real Kathmandu date', () => {
    expect(bookingDateLabel(day, new Date('2026-10-25T18:14:59Z'))).toBe('Mon, 26 Oct');
    expect(bookingDateLabel(day, new Date('2026-10-25T18:15:00Z'))).toBe('Today, Mon, 26 Oct');
    expect(bookingDateLabel('2026-10-27', now)).toBe('Tue, 27 Oct');
  });
  it('starts empty, rejects invalid prefills, clears selection and bounds gear quantities', () => {
    expect(initial().hours).toEqual([]);
    expect(initialCourtPrototype(day, day, 12, now).hours).toEqual([]);
    expect(initialCourtPrototype(day, day, 20, now).hours).toEqual([20]);
    expect(reduce(toggle(initial(), 6), { type: 'clear' }).hours).toEqual([]);
    let state = reduce(initial(), { type: 'gear', id: 'boots', change: -1 });
    expect(state.quantities.boots).toBe(0);
    state = reduce(state, { type: 'gear', id: 'boots', change: 11 });
    expect(state.quantities.boots).toBe(10);
  });
});
