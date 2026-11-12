-- Player and venue accounts: create account with a password, log in with password + SMS code.
-- Existing accounts get no password and must finish "Create account" (verified by SMS) once.

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "failedLogins" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lockedUntil" TIMESTAMP(3),
ADD COLUMN     "passwordChangedAt" TIMESTAMP(3),
ADD COLUMN     "passwordHash" TEXT;

ALTER TABLE "User" ADD CONSTRAINT "User_failedLogins_check" CHECK ("failedLogins" >= 0);
