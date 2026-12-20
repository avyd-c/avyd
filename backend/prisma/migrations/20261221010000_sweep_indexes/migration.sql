-- #476: periodic sweeps scanned whole tables because the columns they filter
-- and order by had no index:
--   users(subscriptionEndDate)                            - subscription reminder / expiry
--   stock_batches(expiryDate)                             - expiry alerts
--   user_subscriptions(status, createdAt)                 - pending subscription expiry
--   assistant_conversation_turns(actionStatus, claimedAt) - stale claim recovery
--
-- Forward-only and non-destructive: this file only creates indexes.

-- CreateIndex
CREATE INDEX "users_subscriptionEndDate_idx" ON "users"("subscriptionEndDate");

-- CreateIndex
CREATE INDEX "stock_batches_expiryDate_idx" ON "stock_batches"("expiryDate");

-- CreateIndex
CREATE INDEX "user_subscriptions_status_createdAt_idx" ON "user_subscriptions"("status", "createdAt");

-- CreateIndex
CREATE INDEX "assistant_conversation_turns_actionStatus_claimedAt_idx" ON "assistant_conversation_turns"("actionStatus", "claimedAt");
