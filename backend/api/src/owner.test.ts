import { describe, expect, it, vi } from 'vitest';
import { OwnerController } from './owner';
import { Database } from './core';
import { BookingService } from './bookings';
import { CatalogService } from './catalog';
describe('owner booking permissions', () => {
  it('rejects player access before any database write', async () => {
    const controller = new OwnerController(
      {} as Database,
      {} as BookingService,
      {} as CatalogService,
    );
    await expect(
      controller.walkIn(
        { user: { id: 'player', role: 'PLAYER', sessionId: 'session' } },
        {},
        'key',
      ),
    ).rejects.toThrow('Venue owner access required');
  });
  it('rejects a cash booking at another owner’s venue before creating a customer', async () => {
    const createCustomer = vi.fn();
    const db = {
      slot: {
        findUnique: vi.fn().mockResolvedValue({ court: { venue: { ownerId: 'different-owner' } } }),
      },
      user: { upsert: createCustomer },
    } as unknown as Database;
    const controller = new OwnerController(db, {} as BookingService, {} as CatalogService);
    await expect(
      controller.walkIn(
        { user: { id: 'owner', role: 'VENUE_OWNER', sessionId: 'session' } },
        {
          slotId: '61742712-4430-4ace-a763-224e1e952bb2',
          name: 'Customer',
          phone: '+9779801234567',
          equipment: [],
        },
        'b582024e-e3f1-4ea0-9d7c-84ac6dfd5601',
      ),
    ).rejects.toThrow('your own venue');
    expect(createCustomer).not.toHaveBeenCalled();
  });
});
