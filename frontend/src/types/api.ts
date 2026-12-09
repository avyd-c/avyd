/** A single field-level error from the server. */
export interface ApiFieldError {
  /** Dotted path from the DTO root, e.g. "items.0.qty", "customerPhone", or "(body)". */
  field: string;
  /** Resolved i18n key — stable across languages, for client logic. */
  code: string;
  /** The same key rendered in the request language, for display. */
  message: string;
}

/** Standard pagination block returned as `meta` on list responses. */
export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * The global response envelope. `data` is always present (null when empty);
 * `errors` and `meta` appear only when applicable so their absence is
 * distinguishable from an empty array.
 */
export interface ApiResponse<T = unknown> {
  statusCode: number;
  success: boolean;
  message: string;
  data: T | null;
  meta?: PaginationMeta;
  errors?: ApiFieldError[];
  /**
   * Present only on a plan-ceiling 403 (`subscription.plan_limit_exceeded`,
   * `AllExceptionsFilter`): the cheapest plan that would allow the request,
   * `null` when already on the top plan. Absent otherwise.
   */
  requiredPlan?: "free" | "plus" | "pro" | null;
}
