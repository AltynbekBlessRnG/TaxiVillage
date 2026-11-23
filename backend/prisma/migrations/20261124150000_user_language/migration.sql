-- The language of pushes and server messages, reported by the app.
ALTER TABLE "User" ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'ru';
