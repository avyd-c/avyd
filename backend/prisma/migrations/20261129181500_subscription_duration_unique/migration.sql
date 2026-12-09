-- One purchasable duration per plan. The seeder writes this pair and a
-- concurrent boot must not mint a second row; this is also what lets the
-- seeder use a real upsert instead of findFirst + create.
CREATE UNIQUE INDEX "subscription_durations_planId_durationInMonths_key"
  ON "subscription_durations"("planId", "durationInMonths");
