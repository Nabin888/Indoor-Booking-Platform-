/** An owner's price rule: an hourly price for some weekdays (or one holiday date) and hours. */
export type PriceRule = {
  id: string;
  /** Null applies to every court at the venue. */
  courtId: string | null;
  label: string;
  /** 0 = Sunday … 6 = Saturday. Empty when `date` is set. */
  days: number[];
  /** Nepal calendar date (YYYY-MM-DD), e.g. a festival holiday. */
  date: string | null;
  fromHour: number;
  toHour: number;
  /** Paisa per hour. */
  price: number;
  createdAt: string | Date;
};

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Weekday (0 = Sunday) of a Nepal calendar date. */
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * The rule that prices one court hour, or null for the base price. A holiday date beats weekday
 * rules, a court's own rule beats a venue-wide one, then the narrower hour window, then the newer.
 */
export function ruleFor<R extends PriceRule>(
  rules: readonly R[],
  courtId: string,
  date: string,
  hour: number,
): R | null {
  const day = weekdayOf(date);
  let best: R | null = null;
  let bestKey: number[] = [];
  for (const r of rules) {
    if (r.courtId && r.courtId !== courtId) continue;
    if (hour < r.fromHour || hour >= r.toHour) continue;
    if (r.date ? r.date !== date : !r.days.includes(day)) continue;
    const key = [
      r.date ? 1 : 0,
      r.courtId ? 1 : 0,
      -(r.toHour - r.fromHour),
      new Date(r.createdAt).getTime(),
    ];
    if (!best || outranks(key, bestKey)) {
      best = r;
      bestKey = key;
    }
  }
  return best;
}
/** Lexicographic comparison of ranking keys. */
function outranks(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! > b[i]!;
  return false;
}

/** Hourly price (paisa) of a court hour after the owner's rules. */
export function priceFor(
  basePrice: number,
  rules: readonly PriceRule[],
  courtId: string,
  date: string,
  hour: number,
) {
  return ruleFor(rules, courtId, date, hour)?.price ?? basePrice;
}

/** "Mon–Fri", "Sat, Sun", "Every day" or the holiday date. */
export function ruleDays(rule: Pick<PriceRule, 'days' | 'date'>) {
  if (rule.date) return rule.date;
  const days = [...new Set(rule.days)].sort((a, b) => a - b);
  if (days.length === 7) return 'Every day';
  if (days.join() === '1,2,3,4,5') return 'Mon–Fri';
  if (days.join() === '0,6') return 'Sat, Sun';
  return days.map((d) => WEEKDAYS[d]).join(', ');
}
