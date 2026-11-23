-- AlterTable
ALTER TABLE "RidePromoPayout" ADD COLUMN     "cardMask" TEXT,
ADD COLUMN     "providerInvoiceId" TEXT,
ADD COLUMN     "providerReason" TEXT,
ADD COLUMN     "providerStatus" TEXT,
ADD COLUMN     "providerStartedAt" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "RidePromoPayout_providerInvoiceId_key" ON "RidePromoPayout"("providerInvoiceId");


-- Invoice numbers for Halyk ePay: unique, and unique in the last six digits
-- as Halyk asks, for the first million payouts.
CREATE SEQUENCE IF NOT EXISTS "halyk_invoice_seq" START 1;
