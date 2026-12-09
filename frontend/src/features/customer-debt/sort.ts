import type { CustomerDebtItemType } from "./schemas";

/**
 * Largest balance first — the list is governed by one number: the debt.
 *
 * Lives outside `schemas.ts` on purpose: the store imports this function at
 * runtime, and importing it from the schema module would pull zod (and its
 * locale table) into the root layout chunk every page — including the public
 * QR menu — has to download (#268).
 */
export const sortDebtsByBalanceDesc = (items: CustomerDebtItemType[]) =>
  [...items].sort((a, b) => b.balance - a.balance);
