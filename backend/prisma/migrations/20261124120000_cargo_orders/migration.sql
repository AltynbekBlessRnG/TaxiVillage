-- CreateEnum
CREATE TYPE "CargoVehicle" AS ENUM ('ANY', 'PICKUP', 'GAZELLE', 'TRUCK');

-- CreateEnum
CREATE TYPE "CargoOrderStatus" AS ENUM ('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELED');

-- CreateEnum
CREATE TYPE "CargoOfferStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN');

-- AlterTable
ALTER TABLE "DriverProfile" ADD COLUMN     "cargoVehicle" "CargoVehicle",
ADD COLUMN     "supportsCargo" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CargoOrder" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "passengerId" TEXT NOT NULL,
    "driverId" TEXT,
    "status" "CargoOrderStatus" NOT NULL DEFAULT 'OPEN',
    "pickupAddress" TEXT NOT NULL,
    "pickupLat" DOUBLE PRECISION,
    "pickupLng" DOUBLE PRECISION,
    "dropoffAddress" TEXT NOT NULL,
    "dropoffLat" DOUBLE PRECISION,
    "dropoffLng" DOUBLE PRECISION,
    "description" TEXT NOT NULL,
    "vehicle" "CargoVehicle" NOT NULL DEFAULT 'ANY',
    "loaders" INTEGER NOT NULL DEFAULT 0,
    "scheduledAt" TIMESTAMP(3),
    "price" DECIMAL(10,2) NOT NULL,
    "finalPrice" DECIMAL(10,2),
    "assignedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "canceledAt" TIMESTAMP(3),

    CONSTRAINT "CargoOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CargoOffer" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "orderId" TEXT NOT NULL,
    "driverId" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "comment" TEXT,
    "status" "CargoOfferStatus" NOT NULL DEFAULT 'PENDING',

    CONSTRAINT "CargoOffer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CargoOrder_status_createdAt_idx" ON "CargoOrder"("status", "createdAt");

-- CreateIndex
CREATE INDEX "CargoOrder_passengerId_createdAt_idx" ON "CargoOrder"("passengerId", "createdAt");

-- CreateIndex
CREATE INDEX "CargoOrder_driverId_status_idx" ON "CargoOrder"("driverId", "status");

-- CreateIndex
CREATE INDEX "CargoOffer_driverId_status_idx" ON "CargoOffer"("driverId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "CargoOffer_orderId_driverId_key" ON "CargoOffer"("orderId", "driverId");

-- AddForeignKey
ALTER TABLE "CargoOrder" ADD CONSTRAINT "CargoOrder_passengerId_fkey" FOREIGN KEY ("passengerId") REFERENCES "PassengerProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargoOrder" ADD CONSTRAINT "CargoOrder_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DriverProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargoOffer" ADD CONSTRAINT "CargoOffer_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "CargoOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CargoOffer" ADD CONSTRAINT "CargoOffer_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

