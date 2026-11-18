-- Where the driver picks the passenger up in the departure city. Nullable, so
-- older apps that do not send it keep working.
ALTER TABLE "IntercityOrder" ADD COLUMN "pickupAddress" TEXT,
ADD COLUMN "pickupLat" DOUBLE PRECISION,
ADD COLUMN "pickupLng" DOUBLE PRECISION;

ALTER TABLE "IntercityBooking" ADD COLUMN "pickupAddress" TEXT,
ADD COLUMN "pickupLat" DOUBLE PRECISION,
ADD COLUMN "pickupLng" DOUBLE PRECISION;
