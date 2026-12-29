-- The number the restaurant sends the Kaspi invoice to. Nullable, so older
-- apps that do not send it keep working.
ALTER TABLE "FoodOrder" ADD COLUMN "kaspiPhone" TEXT;
