-- CreateTable
CREATE TABLE "SmsSend" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "phone" TEXT NOT NULL,
    "sessionId" TEXT,
    "ok" BOOLEAN NOT NULL,
    "error" TEXT,

    CONSTRAINT "SmsSend_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SmsSend_phone_createdAt_idx" ON "SmsSend"("phone", "createdAt");

-- CreateIndex
CREATE INDEX "SmsSend_createdAt_idx" ON "SmsSend"("createdAt");

