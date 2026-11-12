import type { Prisma } from '@prisma/client';
import { nepalDate, priceFor, type PriceRule } from '@kheldim/domain';

type Tx = Prisma.TransactionClient;
const hourFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kathmandu',
  hour: '2-digit',
  hourCycle: 'h23',
});
/** Nepal-time hour (0–23) an hourly slot starts at. */
export const nepalHour = (d: Date) => Number(hourFormat.format(d));

export function venueRules(tx: Pick<Tx, 'priceRule'>, venueId: string): Promise<PriceRule[]> {
  return tx.priceRule.findMany({ where: { venueId }, orderBy: { createdAt: 'asc' } });
}

/** The price of a court hour starting at `startsAt`, after the venue's rules. */
export function slotPrice(
  court: { id: string; basePrice: number },
  rules: readonly PriceRule[],
  startsAt: Date,
) {
  return priceFor(court.basePrice, rules, court.id, nepalDate(startsAt), nepalHour(startsAt));
}

/**
 * Re-applies base prices and rules to every future hour nobody has booked or is holding, so
 * players see the new price at once. Booked hours keep the price they were sold at.
 */
export async function reprice(tx: Tx, venueId: string, courtId?: string) {
  const rules = await venueRules(tx, venueId);
  const slots = await tx.slot.findMany({
    where: {
      court: { venueId, ...(courtId ? { id: courtId } : {}) },
      startsAt: { gt: new Date() },
      booking: null,
      reservation: null,
    },
    select: {
      id: true,
      startsAt: true,
      price: true,
      court: { select: { id: true, basePrice: true } },
    },
  });
  const byPrice = new Map<number, string[]>();
  for (const s of slots) {
    const price = slotPrice(s.court, rules, s.startsAt);
    if (price !== s.price) byPrice.set(price, [...(byPrice.get(price) ?? []), s.id]);
  }
  let changed = 0;
  for (const [price, ids] of byPrice)
    changed += (await tx.slot.updateMany({ where: { id: { in: ids } }, data: { price } })).count;
  return changed;
}
