import axios from "axios";

/**
 * Only HTTP client. Same contract as frontend/src/libs/axios.ts:
 * - baseURL = /api in prod (via Nginx), backend URL in dev (vite proxy).
 * - withCredentials: auth travels in HttpOnly cookies, JS never reads a token.
 * - 401 -> POST /auth/refresh once, then retry (except auth endpoints,
 *   whose 401 is the answer and must surface as-is).
 * - Unwrap the global envelope { success, data, message } -> data.
 */
export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ?? "/api",
  withCredentials: true,
  headers: { "Accept-Language": "fa" },
});

/**
 * Auth endpoints carry no session yet (or renew it): a 401 here is the
 * answer (wrong password on `/auth/login-with-password`, dead refresh on
 * `/auth/refresh`), never a stale session. Retrying those through
 * `POST /auth/refresh` burns the refresh throttle budget and masks the real
 * error behind a refresh failure — the same class of bug fixed in
 * frontend/src/libs/axios.ts.
 */
const AUTH_ENDPOINTS = new Set([
  "/auth/login-with-password",
  "/auth/login-with-otp",
  "/auth/employee-login",
  "/auth/send-otp",
  "/auth/forgot-password",
  "/auth/refresh",
]);

/**
 * True when `url` is one of the auth endpoints above. Accepts bare paths
 * (`/auth/refresh`), `/api`-prefixed paths (`/api/auth/refresh`, as sent
 * through the Vite dev proxy / Nginx) and absolute URLs
 * (`https://host/api/auth/refresh`). Anything else — including non-strings —
 * is false.
 */
export function isAuthEndpoint(url: unknown): boolean {
  if (typeof url !== "string" || url === "") return false;
  let path = url;
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:\/\//.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      return false;
    }
  }
  const end = path.search(/[?#]/);
  if (end !== -1) path = path.slice(0, end);
  if (path.length > 1) path = path.replace(/\/+$/, "");
  if (!path.startsWith("/")) path = `/${path}`;
  if (path.startsWith("/api/")) path = path.slice(4);
  return AUTH_ENDPOINTS.has(path);
}

// Single-flight refresh state: concurrent 401s share one /auth/refresh call,
// then each retries its original request once.
let refreshPromise: Promise<unknown> | null = null;
let sessionDead = false;

// Pure gate behind the 401 interceptor: refresh only a non-retried 401 on a
// session-carrying (non-auth) request while the session is alive.
// `dead` defaults to the live module flag for the interceptor; tests pass it
// explicitly to stay pure.
export function shouldAttemptRefresh(
  status: number | undefined,
  url: unknown,
  retried: unknown,
  dead: boolean = sessionDead,
): boolean {
  if (dead) return false;
  if (status !== 401) return false;
  if (retried) return false;
  if (typeof url !== "string") return false;
  if (isAuthEndpoint(url)) return false;
  return true;
}

function refreshSession() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(
        `${import.meta.env.VITE_API_URL ?? "/api"}/auth/refresh`,
        {},
        { withCredentials: true },
      )
      .then((res) => {
        sessionDead = false;
        return res;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

api.interceptors.response.use(
  (res) => {
    if (typeof res.config?.url === "string" && isAuthEndpoint(res.config.url)) {
      sessionDead = false;
    }
    return res;
  },
  async (error) => {
    const original = error.config;
    if (
      !original ||
      !shouldAttemptRefresh(
        error.response?.status,
        original.url,
        original._retry,
      )
    ) {
      return Promise.reject(error);
    }
    original._retry = true;
    try {
      await refreshSession();
      return api(original);
    } catch (refreshError) {
      if (
        axios.isAxiosError(refreshError) &&
        refreshError.response?.status === 401
      ) {
        sessionDead = true;
        try {
          const { useAuthStore } = await import("@/stores/auth-store");
          useAuthStore.getState().clearSession();
        } catch {
          // ignore
        }
      }
      return Promise.reject(refreshError);
    }
  },
);

/** Backend envelope: { success, data, message, statusCode } */
export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  message: string;
  statusCode: number;
  meta?: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export const unwrap = <T>(envelope: ApiEnvelope<T>): T => envelope.data;

/**
 * HTTP status code of a failed axios call, if it came from a response.
 * Returns `undefined` for network/timeout/refresh failures so callers can
 * branch on 403/404/429 without touching axios internals.
 */
export function getHttpStatus(err: unknown): number | undefined {
  const e = err as { response?: { status?: number } } | null;
  const status = e?.response?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Persian user-facing message for a failed call. The AllExceptionsFilter
 * puts the translated i18n message in `response.data.message` — show that;
 * fall back to the axios message, then a generic one.
 */
export function getErrorMessage(err: unknown): string {
  const e = err as {
    response?: { data?: { message?: string } };
    message?: string;
  } | null;
  return e?.response?.data?.message ?? e?.message ?? "خطای ناشناخته";
}
