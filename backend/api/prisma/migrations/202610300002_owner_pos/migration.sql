-- Turf owner POS: booking channels, venue-side payments, maintenance blocks and venue staff.
ALTER TABLE "Booking" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'APP';
-- Earlier walk-ins were recorded with a cash payment.
UPDATE "Booking" b SET "channel" = 'WALK_IN'
FROM "Payment" p WHERE p."bookingId" = b."id" AND p."provider" = 'cash';
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_channel_check" CHECK ("channel" IN ('APP', 'WALK_IN', 'PHONE'));
-- Online bookings always take an advance. Counter bookings may be reserved with nothing paid yet;
-- what the venue collects is recorded in VenuePayment.
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_money_integrity";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_money_integrity" CHECK (
  "courtTotal" >= 0 AND "equipmentTotal" >= 0
  AND "discount" >= 0 AND "discount" <= "courtTotal"
  AND "total" = "courtTotal" + "equipmentTotal" - "discount"
  AND "advance" >= 0 AND ("advance" > 0 OR "channel" <> 'APP')
  AND "remaining" >= 0
  AND "advance" + "remaining" = "total"
  AND "commission" <= "courtTotal"
  AND "commission" >= -"discount"
);

ALTER TABLE "Slot" ADD COLUMN "blockReason" TEXT;

CREATE TABLE "VenueStaff" (
  "id" UUID NOT NULL,
  "venueId" TEXT NOT NULL,
  "userId" UUID NOT NULL,
  "role" TEXT NOT NULL,
  "addedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VenueStaff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VenueStaff_role_check" CHECK ("role" IN ('MANAGER', 'CASHIER'))
);
CREATE UNIQUE INDEX "VenueStaff_venueId_userId_key" ON "VenueStaff"("venueId", "userId");
CREATE INDEX "VenueStaff_userId_idx" ON "VenueStaff"("userId");
ALTER TABLE "VenueStaff" ADD CONSTRAINT "VenueStaff_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VenueStaff" ADD CONSTRAINT "VenueStaff_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenuePayment" (
  "id" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "venueId" TEXT NOT NULL,
  "amount" INTEGER NOT NULL,
  "method" TEXT NOT NULL,
  "note" TEXT,
  "recordedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VenuePayment_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VenuePayment_amount_check" CHECK ("amount" > 0),
  CONSTRAINT "VenuePayment_method_check" CHECK ("method" IN ('CASH', 'ESEWA_QR', 'CARD', 'BANK'))
);
CREATE INDEX "VenuePayment_venueId_createdAt_idx" ON "VenuePayment"("venueId", "createdAt");
CREATE INDEX "VenuePayment_bookingId_idx" ON "VenuePayment"("bookingId");
ALTER TABLE "VenuePayment" ADD CONSTRAINT "VenuePayment_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VenuePayment" ADD CONSTRAINT "VenuePayment_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
