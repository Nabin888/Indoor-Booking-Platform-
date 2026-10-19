-- Application validation is reinforced by database-level financial invariants.
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_money_integrity" CHECK (
  "courtTotal" >= 0 AND "equipmentTotal" >= 0
  AND "total" = "courtTotal" + "equipmentTotal"
  AND "advance" > 0 AND "remaining" >= 0
  AND "advance" + "remaining" = "total"
  AND "commission" >= 0 AND "commission" <= "courtTotal"
);
ALTER TABLE "Slot" ADD CONSTRAINT "Slot_time_price_integrity"
  CHECK ("endsAt" > "startsAt" AND "price" > 0);
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_inventory_integrity"
  CHECK ("stock" >= 0 AND "price" >= 0);
ALTER TABLE "BookingEquipment" ADD CONSTRAINT "BookingEquipment_quantity_integrity"
  CHECK ("quantity" > 0 AND "unitPrice" >= 0);
