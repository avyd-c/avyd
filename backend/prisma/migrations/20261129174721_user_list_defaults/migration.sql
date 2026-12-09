-- AlterTable
ALTER TABLE "users" ALTER COLUMN "workingDays" SET DEFAULT ARRAY[]::"WorkingDay"[],
ALTER COLUMN "location" SET DEFAULT ARRAY[]::DOUBLE PRECISION[],
ALTER COLUMN "ordering_methods" SET DEFAULT ARRAY[]::"OrderingMethod"[],
ALTER COLUMN "payment_methods" SET DEFAULT ARRAY[]::"UserPaymentMethod"[];
