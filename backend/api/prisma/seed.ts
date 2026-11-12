import { PrismaClient } from '@prisma/client';
import { sports, venues, matches, products } from '../../../packages/domain/src/fixtures';
import { dateAfter } from '@kheldim/domain';
const db = new PrismaClient();
async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new Error('Development seed is forbidden in production');
  const owner = await db.user.upsert({
    where: { phone: '+9779800000001' },
    update: {},
    create: { phone: '+9779800000001', name: 'Nabin Shahi', role: 'VENUE_OWNER' },
  });
  for (const sport of sports)
    await db.sport.upsert({ where: { id: sport.id }, update: sport, create: sport });
  for (const venue of venues) {
    const { courts, equipment, distance: _distance, startingPrice, ...data } = venue;
    await db.venue.upsert({
      where: { id: data.id },
      // Development catalog venues are pre-approved; real venues go through admin review.
      update: data,
      create: { ...data, ownerId: owner.id, status: 'APPROVED' },
    });
    for (const item of equipment)
      await db.equipment.upsert({
        where: { id: item.id },
        update: item,
        create: { ...item, venueId: venue.id },
      });
    for (const court of courts) {
      await db.court.upsert({
        where: { id: court.id },
        update: { ...court, basePrice: startingPrice },
        create: { ...court, venueId: venue.id, basePrice: startingPrice },
      });
      for (let day = 0; day < 15; day++)
        for (let hour = 6; hour < 22; hour++) {
          const date = dateAfter(day);
          const startsAt = new Date(`${date}T${String(hour).padStart(2, '0')}:00:00+05:45`);
          const endsAt = new Date(startsAt.getTime() + 3600000);
          await db.slot.upsert({
            where: { courtId_startsAt: { courtId: court.id, startsAt } },
            update: {},
            create: {
              courtId: court.id,
              startsAt,
              endsAt,
              price: startingPrice + (hour >= 17 ? 50000 : 0),
            },
          });
        }
    }
  }
  for (const match of matches)
    await db.openMatch.upsert({
      where: { id: match.id },
      update: {},
      create: { ...match, startsAt: new Date(match.startsAt) },
    });
  for (const product of products) {
    // Fixtures carry storefront display fields the Product table does not store yet.
    const { id, name, category, price, icon, sizes } = product;
    const row = { id, name, category, price, icon, sizes };
    await db.product.upsert({ where: { id }, update: row, create: row });
  }
  console.log('Seeded catalog and 15 days of slots. Development owner phone: +9779800000001');
}
main().finally(() => db.$disconnect());
