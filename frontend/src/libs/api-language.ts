/**
 * The single source of truth for the language the frontend sends to the API.
 *
 * Changing this is the only place that needs to change if the dashboard ever
 * supports multiple UI languages. The backend honours `Accept-Language`
 * (first), then `x-lang` header, then `?lang=` query, with `fa` fallback.
 */
export const API_LANGUAGE = "fa" as const;
