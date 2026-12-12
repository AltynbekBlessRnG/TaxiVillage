-- The passenger promo now gives cashback on every second ride instead of
-- making it free, so the driver is always paid in full by the passenger.

-- Rename the promo states
ALTER TYPE "RidePromoState" RENAME VALUE 'FREE' TO 'CASHBACK';
ALTER TYPE "RidePromoState" RENAME VALUE 'FREE_DONE' TO 'CASHBACK_DONE';
ALTER TYPE "RidePromoState" RENAME VALUE 'FREE_REVIEW' TO 'CASHBACK_REVIEW';
ALTER TYPE "RidePromoState" RENAME VALUE 'FREE_REJECTED' TO 'CASHBACK_REJECTED';

-- Settings
ALTER TABLE "RidePromoSettings" RENAME COLUMN "freeRideCap" TO "cashbackCap";
ALTER TABLE "RidePromoSettings" RENAME COLUMN "maxFreeRides" TO "maxCashbacks";
ALTER TABLE "RidePromoSettings" ADD COLUMN "minWithdrawal" DECIMAL(10,2) NOT NULL DEFAULT 2000;

-- CreateTable
CREATE TABLE "PassengerCashbackPayout" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "passengerId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "kaspiPhone" TEXT NOT NULL,
    "status" "PromoPayoutStatus" NOT NULL DEFAULT 'REQUESTED',
    "paidAt" TIMESTAMP(3),
    "note" TEXT,

    CONSTRAINT "PassengerCashbackPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PassengerCashbackPayout_passengerId_createdAt_idx" ON "PassengerCashbackPayout"("passengerId", "createdAt");

-- CreateIndex
CREATE INDEX "PassengerCashbackPayout_status_createdAt_idx" ON "PassengerCashbackPayout"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "PassengerCashbackPayout" ADD CONSTRAINT "PassengerCashbackPayout_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "PassengerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Rides: the promo amount is now cashback owed to the passenger, and rides
-- are no longer tied to driver payouts.
ALTER TABLE "Ride" RENAME COLUMN "promoDiscount" TO "promoCashback";
ALTER TABLE "Ride" DROP CONSTRAINT "Ride_promoPayoutId_fkey";
ALTER TABLE "Ride" DROP COLUMN "promoPayoutId";
ALTER TABLE "Ride" ADD COLUMN "cashbackPayoutId" TEXT;
ALTER TABLE "Ride" ADD CONSTRAINT "Ride_cashbackPayoutId_fkey" FOREIGN KEY ("cashbackPayoutId") REFERENCES "PassengerCashbackPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;
