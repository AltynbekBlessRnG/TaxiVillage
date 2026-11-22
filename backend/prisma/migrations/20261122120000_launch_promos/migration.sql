-- CreateEnum
CREATE TYPE "RidePromoState" AS ENUM ('PAID_COUNTED', 'PAID_SKIPPED', 'FREE', 'FREE_DONE', 'FREE_REVIEW', 'FREE_REJECTED');

-- CreateEnum
CREATE TYPE "DriverBonusKind" AS ENUM ('RIDE', 'DAILY_TARGET');

-- AlterTable
ALTER TABLE "Ride" ADD COLUMN     "driverBonusCounted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "promoDiscount" DECIMAL(10,2),
ADD COLUMN     "promoFlag" TEXT,
ADD COLUMN     "promoPayoutId" TEXT,
ADD COLUMN     "promoState" "RidePromoState";

-- CreateTable
CREATE TABLE "RidePromoSettings" (
    "id" TEXT NOT NULL DEFAULT 'free-ride',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "freeRideCap" DECIMAL(10,2) NOT NULL DEFAULT 500,
    "maxFreeRides" INTEGER NOT NULL DEFAULT 5,
    "totalBudget" DECIMAL(10,2) NOT NULL DEFAULT 150000,
    "weeklyBudget" DECIMAL(10,2) NOT NULL DEFAULT 37500,

    CONSTRAINT "RidePromoSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RidePromoPayout" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "driverId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "note" TEXT,

    CONSTRAINT "RidePromoPayout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverBonusSettings" (
    "id" TEXT NOT NULL DEFAULT 'driver-bonus',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "startsAt" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "perRide" DECIMAL(10,2) NOT NULL DEFAULT 200,
    "maxRidesPerDay" INTEGER NOT NULL DEFAULT 6,
    "dailyTarget" INTEGER NOT NULL DEFAULT 20,
    "dailyTargetBonus" DECIMAL(10,2) NOT NULL DEFAULT 2500,
    "totalBudget" DECIMAL(10,2) NOT NULL DEFAULT 120000,
    "weeklyBudget" DECIMAL(10,2) NOT NULL DEFAULT 30000,

    CONSTRAINT "DriverBonusSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriverBonus" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "key" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "kind" "DriverBonusKind" NOT NULL,
    "rideId" TEXT,
    "amount" DECIMAL(10,2) NOT NULL,
    "payoutId" TEXT,

    CONSTRAINT "DriverBonus_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RidePromoPayout_driverId_createdAt_idx" ON "RidePromoPayout"("driverId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DriverBonus_key_key" ON "DriverBonus"("key");

-- CreateIndex
CREATE INDEX "DriverBonus_driverId_createdAt_idx" ON "DriverBonus"("driverId", "createdAt");

-- CreateIndex
CREATE INDEX "DriverBonus_createdAt_idx" ON "DriverBonus"("createdAt");

-- CreateIndex
CREATE INDEX "Ride_passengerId_promoState_idx" ON "Ride"("passengerId", "promoState");

-- CreateIndex
CREATE INDEX "Ride_driverId_promoState_idx" ON "Ride"("driverId", "promoState");

-- AddForeignKey
ALTER TABLE "Ride" ADD CONSTRAINT "Ride_promoPayoutId_fkey" FOREIGN KEY ("promoPayoutId") REFERENCES "RidePromoPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RidePromoPayout" ADD CONSTRAINT "RidePromoPayout_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverBonus" ADD CONSTRAINT "DriverBonus_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverBonus" ADD CONSTRAINT "DriverBonus_rideId_fkey" FOREIGN KEY ("rideId") REFERENCES "Ride"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DriverBonus" ADD CONSTRAINT "DriverBonus_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "RidePromoPayout"("id") ON DELETE SET NULL ON UPDATE CASCADE;

