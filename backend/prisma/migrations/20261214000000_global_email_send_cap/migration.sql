CREATE TYPE "EmailSendStatus" AS ENUM ('RESERVED', 'SENT', 'FAILED', 'BLOCKED');

CREATE TABLE "EmailSendAttempt" (
    "id" TEXT NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "recipientCount" INTEGER NOT NULL,
    "status" "EmailSendStatus" NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailSendAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "EmailSendAttempt_dedupeKey_key"
ON "EmailSendAttempt"("dedupeKey");

CREATE INDEX "EmailSendAttempt_createdAt_status_idx"
ON "EmailSendAttempt"("createdAt", "status");
