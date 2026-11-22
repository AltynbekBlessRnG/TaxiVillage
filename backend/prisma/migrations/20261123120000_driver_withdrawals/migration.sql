-- CreateEnum
CREATE TYPE "PromoPayoutStatus" AS ENUM ('REQUESTED', 'PAID');

-- AlterTable
ALTER TABLE "RidePromoPayout" ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "status" "PromoPayoutStatus" NOT NULL DEFAULT 'PAID';

-- AlterTable
ALTER TABLE "DriverBonusSettings" ADD COLUMN     "minWithdrawal" DECIMAL(10,2) NOT NULL DEFAULT 2000;

-- CreateIndex
CREATE INDEX "RidePromoPayout_status_createdAt_idx" ON "RidePromoPayout"("status", "createdAt");


-- Payouts made before withdrawals existed went out when they were recorded.
UPDATE "RidePromoPayout" SET "paidAt" = "createdAt" WHERE "paidAt" IS NULL;
