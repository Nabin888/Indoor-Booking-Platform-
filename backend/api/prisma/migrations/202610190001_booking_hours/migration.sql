CREATE TABLE "BookingHour" (
  "id" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "slotId" UUID,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "price" INTEGER NOT NULL,
  CONSTRAINT "BookingHour_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "BookingHour_time_price_integrity" CHECK ("endsAt" > "startsAt" AND "price" > 0)
);
CREATE UNIQUE INDEX "BookingHour_slotId_key" ON "BookingHour"("slotId");
CREATE INDEX "BookingHour_bookingId_startsAt_idx" ON "BookingHour"("bookingId", "startsAt");
ALTER TABLE "BookingHour" ADD CONSTRAINT "BookingHour_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BookingHour" ADD CONSTRAINT "BookingHour_slotId_fkey" FOREIGN KEY ("slotId") REFERENCES "Slot"("id") ON DELETE SET NULL ON UPDATE CASCADE;
-- Preserve every existing booking's recorded hour, price and active hold.
INSERT INTO "BookingHour" ("id", "bookingId", "slotId", "startsAt", "endsAt", "price")
SELECT "id", "id", CASE WHEN "status" IN ('PAYMENT_PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED') THEN "slotId" ELSE NULL END, "startsAt", "endsAt", "courtTotal" FROM "Booking";