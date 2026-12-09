-- Idempotent shift clock-in: at most one open shift per employee, and per owner
-- self-open (employeeId IS NULL). Dedupe any pre-existing duplicate open rows
-- first, keeping the newest per key, then add partial unique indexes.

DELETE FROM "shifts"
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY "employeeId"
             ORDER BY "clockInAt" DESC, id DESC
           ) AS rn
    FROM "shifts"
    WHERE status = 'open' AND "employeeId" IS NOT NULL
  ) AS ranked
  WHERE rn > 1
);

DELETE FROM "shifts"
WHERE id IN (
  SELECT id FROM (
    SELECT id,
           ROW_NUMBER() OVER (
             PARTITION BY "ownerId"
             ORDER BY "clockInAt" DESC, id DESC
           ) AS rn
    FROM "shifts"
    WHERE status = 'open' AND "employeeId" IS NULL
  ) AS ranked
  WHERE rn > 1
);

CREATE UNIQUE INDEX "shifts_employee_open_unique"
  ON "shifts" ("employeeId")
  WHERE status = 'open' AND "employeeId" IS NOT NULL;

CREATE UNIQUE INDEX "shifts_owner_self_open_unique"
  ON "shifts" ("ownerId")
  WHERE status = 'open' AND "employeeId" IS NULL;
