-- Existing users are intentionally not marked phone-verified by this migration.
ALTER TABLE "User" ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Booking" ADD COLUMN "confirmedAt" TIMESTAMP(3);
-- This records the existing server verification timestamp, never a client claim.
UPDATE "Booking" b SET "confirmedAt" = p."verifiedAt"
FROM "Payment" p WHERE p."bookingId" = b.id AND p.status = 'VERIFIED'
AND p."verifiedAt" IS NOT NULL AND b.status IN ('CONFIRMED', 'CHECKED_IN', 'COMPLETED')
AND COALESCE(p."providerReference", '') NOT LIKE 'DEV-%';
CREATE INDEX "Booking_status_startsAt_id_idx" ON "Booking"("status", "startsAt", "id");

CREATE TABLE "SmsDelivery" (
  "id" UUID NOT NULL,
  "reference" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "messageId" TEXT,
  "batchId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "statusAttempts" INTEGER NOT NULL DEFAULT 0,
  "nextStatusAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC'::text, now()),
  "lastErrorCode" TEXT,
  CONSTRAINT "SmsDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SmsDelivery_reference_key" ON "SmsDelivery"("reference");
CREATE INDEX "SmsDelivery_status_nextStatusAt_idx" ON "SmsDelivery"("status", "nextStatusAt");
CREATE INDEX "SmsDelivery_expiresAt_idx" ON "SmsDelivery"("expiresAt");

CREATE TABLE "SmsReminder" (
  "id" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL,
  "dispatchStartedAt" TIMESTAMP(3),
  "leaseUntil" TIMESTAMP(3),
  "claimToken" UUID,
  "acceptedAt" TIMESTAMP(3),
  "lastErrorCode" TEXT,
  "deliveryId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT timezone('UTC'::text, now()),
  CONSTRAINT "SmsReminder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SmsReminder_bookingId_startsAt_key" ON "SmsReminder"("bookingId", "startsAt");
CREATE UNIQUE INDEX "SmsReminder_deliveryId_key" ON "SmsReminder"("deliveryId");
CREATE INDEX "SmsReminder_status_nextAttemptAt_idx" ON "SmsReminder"("status", "nextAttemptAt");
CREATE INDEX "SmsReminder_status_leaseUntil_idx" ON "SmsReminder"("status", "leaseUntil");
ALTER TABLE "SmsReminder" ADD CONSTRAINT "SmsReminder_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SmsReminder" ADD CONSTRAINT "SmsReminder_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "SmsDelivery"("id") ON DELETE SET NULL ON UPDATE CASCADE;
