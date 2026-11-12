-- Admin portal foundation. Additive: existing users, venues, bookings and audit history are preserved.
CREATE TYPE "AdminRole" AS ENUM ('SUPER_ADMIN', 'PLATFORM_MANAGER', 'SPECIALIST_ADMIN');
CREATE TYPE "AdminStatus" AS ENUM ('INVITED', 'ACTIVE', 'SUSPENDED');
CREATE TYPE "VenueStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'CHANGES_REQUESTED', 'APPROVED', 'REJECTED', 'SUSPENDED');

-- Customer account controls.
ALTER TABLE "User"
  ADD COLUMN "suspendedAt" TIMESTAMP(3),
  ADD COLUMN "suspensionReason" TEXT,
  ADD COLUMN "marketingPushOptOut" BOOLEAN NOT NULL DEFAULT false;

-- Every venue that already exists is live, so it stays APPROVED. New venues start as DRAFT.
ALTER TABLE "Venue"
  ADD COLUMN "status" "VenueStatus" NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN "statusReason" TEXT,
  ADD COLUMN "submittedAt" TIMESTAMP(3),
  ADD COLUMN "reviewedAt" TIMESTAMP(3),
  ADD COLUMN "application" JSONB,
  ADD COLUMN "openingHour" INTEGER,
  ADD COLUMN "closingHour" INTEGER,
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "Venue" ALTER COLUMN "status" SET DEFAULT 'DRAFT';
ALTER TABLE "Venue" ADD CONSTRAINT "Venue_hours_integrity" CHECK (
  ("openingHour" IS NULL AND "closingHour" IS NULL)
  OR ("openingHour" >= 0 AND "closingHour" <= 24 AND "openingHour" < "closingHour")
);
CREATE INDEX "Venue_status_idx" ON "Venue"("status");

CREATE TABLE "VenueReviewEvent" (
  "id" UUID NOT NULL,
  "venueId" TEXT NOT NULL,
  "actorType" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "fromStatus" "VenueStatus",
  "toStatus" "VenueStatus" NOT NULL,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VenueReviewEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VenueReviewEvent_venueId_createdAt_idx" ON "VenueReviewEvent"("venueId", "createdAt");
ALTER TABLE "VenueReviewEvent" ADD CONSTRAINT "VenueReviewEvent_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "VenueDocument" (
  "id" UUID NOT NULL,
  "venueId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "fileName" TEXT NOT NULL,
  "mimeType" TEXT NOT NULL,
  "size" INTEGER NOT NULL,
  "sha256" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "uploadedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VenueDocument_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "VenueDocument_size_check" CHECK ("size" > 0)
);
CREATE UNIQUE INDEX "VenueDocument_storageKey_key" ON "VenueDocument"("storageKey");
CREATE INDEX "VenueDocument_venueId_idx" ON "VenueDocument"("venueId");
ALTER TABLE "VenueDocument" ADD CONSTRAINT "VenueDocument_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Offers and coupons.
CREATE TABLE "Offer" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "type" TEXT NOT NULL,
  "value" INTEGER NOT NULL,
  "maxDiscount" INTEGER,
  "minAmount" INTEGER NOT NULL DEFAULT 0,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "totalLimit" INTEGER,
  "perUserLimit" INTEGER NOT NULL DEFAULT 1,
  "firstBookingOnly" BOOLEAN NOT NULL DEFAULT false,
  "venueIds" TEXT[],
  "sportIds" TEXT[],
  "fundedBy" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "createdById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Offer_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Offer_rules_integrity" CHECK (
    "type" IN ('PERCENTAGE', 'FIXED')
    AND "value" > 0
    AND ("type" <> 'PERCENTAGE' OR "value" <= 10000)
    AND ("maxDiscount" IS NULL OR "maxDiscount" > 0)
    AND "minAmount" >= 0
    AND "endsAt" > "startsAt"
    AND ("totalLimit" IS NULL OR "totalLimit" > 0)
    AND "perUserLimit" > 0
    AND "fundedBy" IN ('PLATFORM', 'VENUE')
    AND "status" IN ('DRAFT', 'ACTIVE', 'DISABLED')
  )
);
CREATE UNIQUE INDEX "Offer_code_key" ON "Offer"("code");
CREATE INDEX "Offer_status_startsAt_endsAt_idx" ON "Offer"("status", "startsAt", "endsAt");

CREATE TABLE "OfferRedemption" (
  "id" UUID NOT NULL,
  "offerId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "amount" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfferRedemption_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OfferRedemption_amount_check" CHECK ("amount" > 0)
);
CREATE UNIQUE INDEX "OfferRedemption_bookingId_key" ON "OfferRedemption"("bookingId");
CREATE INDEX "OfferRedemption_offerId_userId_idx" ON "OfferRedemption"("offerId", "userId");
ALTER TABLE "OfferRedemption" ADD CONSTRAINT "OfferRedemption_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfferRedemption" ADD CONSTRAINT "OfferRedemption_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OfferRedemption" ADD CONSTRAINT "OfferRedemption_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Discounts reduce the total. Commission keeps its undiscounted basis; a platform-funded
-- discount may make it negative (a subsidy owed to the venue), never below -discount.
ALTER TABLE "Booking"
  ADD COLUMN "discount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "offerId" UUID,
  ADD COLUMN "discountFundedBy" TEXT;
ALTER TABLE "Booking" DROP CONSTRAINT "Booking_money_integrity";
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_money_integrity" CHECK (
  "courtTotal" >= 0 AND "equipmentTotal" >= 0
  AND "discount" >= 0 AND "discount" <= "courtTotal"
  AND "total" = "courtTotal" + "equipmentTotal" - "discount"
  AND "advance" > 0 AND "remaining" >= 0
  AND "advance" + "remaining" = "total"
  AND "commission" <= "courtTotal"
  AND "commission" >= -"discount"
);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_discount_funding" CHECK (
  ("discount" = 0 AND "discountFundedBy" IS NULL)
  OR ("discount" > 0 AND "offerId" IS NOT NULL AND "discountFundedBy" IN ('PLATFORM', 'VENUE'))
);
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_offerId_fkey" FOREIGN KEY ("offerId") REFERENCES "Offer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Announcements and CMS.
CREATE TABLE "Announcement" (
  "id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "placement" TEXT NOT NULL,
  "audience" TEXT NOT NULL DEFAULT 'ALL',
  "priority" INTEGER NOT NULL DEFAULT 0,
  "imageUrl" TEXT,
  "ctaLabel" TEXT,
  "ctaLink" TEXT,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "publishAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "frequency" TEXT NOT NULL DEFAULT 'ALWAYS',
  "dismissible" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdById" UUID NOT NULL,
  "updatedById" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Announcement_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Announcement_values_check" CHECK (
    "status" IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')
    AND "placement" IN ('HOME_BANNER', 'CARD', 'POPUP')
    AND "audience" IN ('ALL', 'PLAYERS', 'VENUE_OWNERS')
    AND "frequency" IN ('ALWAYS', 'ONCE_PER_USER', 'ONCE_PER_SESSION')
    AND ("expiresAt" IS NULL OR "publishAt" IS NULL OR "expiresAt" > "publishAt")
    -- Only critical notices may be non-dismissible.
    AND ("dismissible" OR "kind" IN ('CRITICAL', 'MAINTENANCE'))
  )
);
CREATE INDEX "Announcement_status_placement_idx" ON "Announcement"("status", "placement");

-- Push campaigns reuse Notification -> PushOutbox -> PushDelivery for durable delivery.
CREATE TABLE "NotificationCampaign" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "imageUrl" TEXT,
  "link" TEXT,
  "audience" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "scheduledAt" TIMESTAMP(3),
  "audienceSize" INTEGER,
  "createdById" UUID NOT NULL,
  "approvedById" UUID,
  "approvedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "NotificationCampaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationCampaign_status_check" CHECK (
    "status" IN ('DRAFT', 'PENDING_APPROVAL', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED', 'FAILED')
  )
);
CREATE INDEX "NotificationCampaign_status_scheduledAt_idx" ON "NotificationCampaign"("status", "scheduledAt");
ALTER TABLE "Notification" ADD COLUMN "link" TEXT, ADD COLUMN "campaignId" UUID;
CREATE INDEX "Notification_campaignId_idx" ON "Notification"("campaignId");
ALTER TABLE "Notification" ADD CONSTRAINT "Notification_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "NotificationCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Refunds are recorded, approved by a second person, and completed with a provider reference.
CREATE TABLE "RefundRequest" (
  "id" UUID NOT NULL,
  "bookingId" UUID NOT NULL,
  "amount" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "requestedById" UUID NOT NULL,
  "reviewedById" UUID,
  "reviewedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "providerReference" TEXT,
  "completedById" UUID,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RefundRequest_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RefundRequest_integrity" CHECK (
    "amount" > 0
    AND "status" IN ('REQUESTED', 'APPROVED', 'REJECTED', 'COMPLETED')
    AND ("reviewedById" IS NULL OR "reviewedById" <> "requestedById")
    AND ("status" <> 'COMPLETED' OR ("providerReference" IS NOT NULL AND "completedAt" IS NOT NULL))
  )
);
CREATE UNIQUE INDEX "RefundRequest_providerReference_key" ON "RefundRequest"("providerReference");
CREATE INDEX "RefundRequest_status_createdAt_idx" ON "RefundRequest"("status", "createdAt");
CREATE INDEX "RefundRequest_bookingId_idx" ON "RefundRequest"("bookingId");
ALTER TABLE "RefundRequest" ADD CONSTRAINT "RefundRequest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "PlatformSetting" (
  "key" TEXT NOT NULL,
  "value" JSONB NOT NULL,
  "updatedById" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

-- Staff identities are separate from customer accounts.
CREATE TABLE "AdminUser" (
  "id" UUID NOT NULL,
  "email" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "role" "AdminRole" NOT NULL,
  "status" "AdminStatus" NOT NULL DEFAULT 'INVITED',
  "permissions" TEXT[],
  "passwordHash" TEXT,
  "mfaSecret" TEXT,
  "mfaEnabledAt" TIMESTAMP(3),
  "recoveryCodes" TEXT[],
  "failedLogins" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil" TIMESTAMP(3),
  "lastLoginAt" TIMESTAMP(3),
  "passwordChangedAt" TIMESTAMP(3),
  "invitedById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AdminUser_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminUser_email_lowercase" CHECK ("email" = lower("email")),
  CONSTRAINT "AdminUser_active_has_mfa" CHECK (
    "status" <> 'ACTIVE' OR ("passwordHash" IS NOT NULL AND "mfaSecret" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "AdminUser_email_key" ON "AdminUser"("email");

CREATE TABLE "AdminSession" (
  "id" UUID NOT NULL,
  "adminId" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "stepUpAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedReason" TEXT,
  "ipHash" TEXT,
  "userAgent" TEXT,
  CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AdminSession_tokenHash_key" ON "AdminSession"("tokenHash");
CREATE INDEX "AdminSession_adminId_revokedAt_idx" ON "AdminSession"("adminId", "revokedAt");
ALTER TABLE "AdminSession" ADD CONSTRAINT "AdminSession_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "AdminSetupToken" (
  "id" UUID NOT NULL,
  "adminId" UUID NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "purpose" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminSetupToken_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminSetupToken_purpose_check" CHECK ("purpose" IN ('INVITE', 'RESET'))
);
CREATE UNIQUE INDEX "AdminSetupToken_tokenHash_key" ON "AdminSetupToken"("tokenHash");
CREATE INDEX "AdminSetupToken_adminId_usedAt_idx" ON "AdminSetupToken"("adminId", "usedAt");
ALTER TABLE "AdminSetupToken" ADD CONSTRAINT "AdminSetupToken_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "AdminUser"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Audit trail: richer context, and append-only at the database level.
ALTER TABLE "AuditEvent"
  ADD COLUMN "actorType" TEXT NOT NULL DEFAULT 'user',
  ADD COLUMN "entityType" TEXT,
  ADD COLUMN "before" JSONB,
  ADD COLUMN "after" JSONB,
  ADD COLUMN "reason" TEXT,
  ADD COLUMN "requestId" TEXT;
UPDATE "AuditEvent" SET "actorType" = 'payment-provider' WHERE "actorId" = 'payment-provider';
CREATE INDEX "AuditEvent_actorId_createdAt_idx" ON "AuditEvent"("actorId", "createdAt");
CREATE INDEX "AuditEvent_action_createdAt_idx" ON "AuditEvent"("action", "createdAt");
CREATE INDEX "AuditEvent_createdAt_idx" ON "AuditEvent"("createdAt");
-- Deletion is possible only inside a transaction that explicitly opts in
-- (SET LOCAL kheldim.audit_purge = 'on'), for retention jobs and isolated test cleanup.
CREATE FUNCTION "audit_event_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('kheldim.audit_purge', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AuditEvent is append-only';
END
$$;
CREATE TRIGGER "AuditEvent_append_only" BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION "audit_event_append_only"();
CREATE TRIGGER "AuditEvent_no_truncate" BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION "audit_event_append_only"();
