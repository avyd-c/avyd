/**
 * The campaign vocabulary (#209).
 *
 * Every list is a const array + derived union, never a TypeScript `enum`
 * (CONVENTIONS-backend): the DTO validates with `@IsIn` against the same
 * array, and the Prisma enum in `schema.prisma` mirrors it.
 */

export const CAMPAIGN_CHANNELS = ['sms', 'email', 'push'] as const;
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number];

/**
 * Segment definitions. A segment is a QUERY over customer/order data, never a
 * stored list:
 * - `all`      every live customer of the tenant,
 * - `loyal`    customers with at least {@link LOYAL_MIN_ORDERS} non-cancelled
 *              orders,
 * - `inactive` customers with no order in the last `inactiveDays` days (their
 *              own creation date counts as the last activity when they never
 *              ordered),
 * - `debtors`  customers whose ledger still has an outstanding balance.
 */
export const CAMPAIGN_SEGMENTS = [
  'all',
  'loyal',
  'inactive',
  'debtors',
] as const;
export type CampaignSegment = (typeof CAMPAIGN_SEGMENTS)[number];

export const CAMPAIGN_STATUSES = [
  'draft',
  'scheduled',
  'sending',
  'sent',
  'failed',
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number];

export const CAMPAIGN_DISPATCH_STATUSES = [
  'pending',
  'sent',
  'failed',
] as const;
export type CampaignDispatchStatus =
  (typeof CAMPAIGN_DISPATCH_STATUSES)[number];

/** A customer with this many non-cancelled orders counts as loyal. */
export const LOYAL_MIN_ORDERS = 3;

/** The inactive window used when the campaign leaves `inactiveDays` unset. */
export const DEFAULT_INACTIVE_DAYS = 30;

/** Upper bound of the inactive window (ten years), mirrored by the DTO. */
export const INACTIVE_DAYS_MAX = 3650;

/**
 * Attempts one recipient row may take. A provider failure is retried, but a
 * row that already reached `sent` is never sent again.
 */
export const MAX_DISPATCH_ATTEMPTS = 3;

/**
 * A `pending` row older than this is treated as a crashed attempt and may be
 * re-claimed. A live send updates the row within the same request, so this
 * only ever matches an abandoned one.
 */
export const DISPATCH_STALE_MS = 5 * 60 * 1000;

/**
 * A campaign stuck in `sending` for longer than this may be re-claimed: the
 * process that claimed it is gone. The campaign row is only touched at claim
 * and finish, so `updatedAt` is the claim time.
 */
export const SENDING_STALE_MS = 10 * 60 * 1000;

/** The scheduler re-runs the (idempotent) due selection every minute. */
export const CAMPAIGN_TICK_MS = 60 * 1000;

/** Lifetime of one campaign's Redis claim: two ticks, so a slow batch holds it. */
export const CAMPAIGN_CLAIM_TTL_MS = 10 * 60 * 1000;

/** Rows the scheduler handles per tick; a backlog drains over several ticks. */
export const CAMPAIGN_BATCH = 50;

/** Recipients a preview echoes back for the owner to eyeball. */
export const PREVIEW_SAMPLE_SIZE = 5;

/** The Redis key prefix of a scheduled campaign's claim. */
export const CAMPAIGN_CLAIM_PREFIX = 'campaign:send:';
