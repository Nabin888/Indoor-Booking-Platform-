-- Additive only: existing users, bookings, sessions and notification history are preserved.
ALTER TABLE "Notification" ADD COLUMN "type" TEXT, ADD COLUMN "targetId" TEXT;
CREATE TABLE "PushDevice" (
  "id" UUID NOT NULL,
  "installationId" UUID NOT NULL,
  "installationHash" TEXT NOT NULL,
  "userId" UUID NOT NULL,
  "sessionId" UUID NOT NULL,
  "platform" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  CONSTRAINT "PushDevice_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushDevice_platform_check" CHECK ("platform" IN ('android', 'ios'))
);
CREATE UNIQUE INDEX "PushDevice_installationId_key" ON "PushDevice"("installationId");
CREATE UNIQUE INDEX "PushDevice_token_key" ON "PushDevice"("token");
CREATE INDEX "PushDevice_userId_active_idx" ON "PushDevice"("userId", "active");
CREATE INDEX "PushDevice_sessionId_active_idx" ON "PushDevice"("sessionId", "active");
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDevice" ADD CONSTRAINT "PushDevice_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "PushOutbox" (
  "id" UUID NOT NULL,
  "notificationId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "leaseUntil" TIMESTAMP(3),
  "leaseToken" UUID,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP AT TIME ZONE 'UTC'),
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "PushOutbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushOutbox_status_check" CHECK ("status" IN ('PENDING', 'PROCESSING', 'DELIVERED', 'NO_DEVICES', 'FAILED', 'EXPIRED'))
);
CREATE UNIQUE INDEX "PushOutbox_notificationId_key" ON "PushOutbox"("notificationId");
CREATE INDEX "PushOutbox_status_nextAttemptAt_idx" ON "PushOutbox"("status", "nextAttemptAt");
ALTER TABLE "PushOutbox" ADD CONSTRAINT "PushOutbox_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "Notification"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "PushDelivery" (
  "id" UUID NOT NULL,
  "outboxId" UUID NOT NULL,
  "deviceId" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "deliveredAt" TIMESTAMP(3),
  CONSTRAINT "PushDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PushDelivery_status_check" CHECK ("status" IN ('PENDING', 'DELIVERED', 'INVALID', 'SKIPPED', 'FAILED'))
);
CREATE UNIQUE INDEX "PushDelivery_outboxId_deviceId_key" ON "PushDelivery"("outboxId", "deviceId");
CREATE INDEX "PushDelivery_outboxId_status_idx" ON "PushDelivery"("outboxId", "status");
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_outboxId_fkey" FOREIGN KEY ("outboxId") REFERENCES "PushOutbox"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PushDelivery" ADD CONSTRAINT "PushDelivery_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "PushDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;
