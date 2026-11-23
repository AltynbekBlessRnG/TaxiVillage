-- AlterTable
ALTER TABLE "RidePromoPayout" ADD COLUMN     "provider" TEXT;

-- CreateTable
CREATE TABLE "DriverPayoutCard" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "driverId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "token" TEXT,
    "last4" TEXT,
    "brand" TEXT,
    "pendingCheckout" TEXT,
    "pendingStartedAt" TIMESTAMP(3),

    CONSTRAINT "DriverPayoutCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriverPayoutCard_driverId_key" ON "DriverPayoutCard"("driverId");

-- AddForeignKey
ALTER TABLE "DriverPayoutCard" ADD CONSTRAINT "DriverPayoutCard_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "DriverProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

