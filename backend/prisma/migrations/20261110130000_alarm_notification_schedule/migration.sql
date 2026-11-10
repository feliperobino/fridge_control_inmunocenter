-- Remove duplicate open events before enforcing one active event per fridge/type.
WITH duplicate_events AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "fridgeId", "type"
      ORDER BY "createdAt", "id"
    ) AS row_number
  FROM "AlarmEvent"
  WHERE "resolvedAt" IS NULL
)
DELETE FROM "AlarmEvent"
WHERE "id" IN (
  SELECT "id" FROM duplicate_events WHERE row_number > 1
);

CREATE UNIQUE INDEX "AlarmEvent_one_open_per_fridge_type_key"
ON "AlarmEvent" ("fridgeId", "type")
WHERE "resolvedAt" IS NULL;

CREATE TABLE "AlarmNotification" (
    "id" TEXT NOT NULL,
    "alarmEventId" TEXT NOT NULL,
    "stageMinute" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlarmNotification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "AlarmNotification_alarmEventId_stageMinute_key"
ON "AlarmNotification" ("alarmEventId", "stageMinute");

CREATE INDEX "AlarmNotification_alarmEventId_idx"
ON "AlarmNotification" ("alarmEventId");

ALTER TABLE "AlarmNotification"
ADD CONSTRAINT "AlarmNotification_alarmEventId_fkey"
FOREIGN KEY ("alarmEventId") REFERENCES "AlarmEvent"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
