/**
 * Complaint status machine (pure, no Nest dependencies so it is trivially
 * unit-testable).
 *
 * Lifecycle: new -> in_review -> resolved | rejected. `resolved` and
 * `rejected` are terminal — a closed complaint is never reopened. A follow-up
 * reply without a status change is always allowed, even on a closed
 * complaint.
 */
export const COMPLAINT_TYPES = [
  'food_quality',
  'service',
  'hygiene',
  'delivery',
  'other',
] as const;

export type ComplaintType = (typeof COMPLAINT_TYPES)[number];

export const COMPLAINT_STATUSES = [
  'new',
  'in_review',
  'resolved',
  'rejected',
] as const;

export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

const COMPLAINT_TRANSITIONS: Record<ComplaintStatus, ComplaintStatus[]> = {
  new: ['in_review'],
  in_review: ['resolved', 'rejected'],
  resolved: [],
  rejected: [],
};

/** Raw machine check, actor-agnostic. Unknown statuses reject, never throw. */
export function isValidComplaintTransition(from: string, to: string): boolean {
  const next: readonly string[] =
    (COMPLAINT_TRANSITIONS as Record<string, readonly string[]>)[from] ?? [];
  return next.includes(to);
}
