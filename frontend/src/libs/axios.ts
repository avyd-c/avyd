import axios from "axios";
import { API_LANGUAGE } from "./api-language";

// Local `npm run dev` has no env file (they are gitignored), so a missing
// NEXT_PUBLIC_API_URL must fall back to the Nginx `/api` prefix instead of
// building `undefined/auth/refresh`.
export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "/api";

const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
});

api.interceptors.request.use((config) => {
  // Authentication travels in HttpOnly cookies (sent automatically via
  // withCredentials). JavaScript never reads or writes tokens.
  config.headers["Accept-Language"] = API_LANGUAGE;
  return config;
});

// Storefront routes carry no session: a 401 here is the answer (unknown id
// or wrong token on `/order/public/*`, unknown slug on `/menu/public/*`),
// never a stale session. Retrying those through `POST /auth/refresh` burns
// the 20/min refresh budget and masks the real error behind a refresh
// failure (#76).
const PUBLIC_PREFIXES = ["/order/public/", "/menu/public/", "/complaint/public/"];

export function isPublicRequest(url: unknown): boolean {
  return (
    typeof url === "string" &&
    PUBLIC_PREFIXES.some((prefix) => url.startsWith(prefix))
  );
}

// A 401 here is the answer (wrong password, bad OTP, unknown phone), never a
// stale session: retrying it through `POST /auth/refresh` burns the refresh
// budget and — worse — used to reload the page, wiping the login form before
// the user ever saw the error. Paths are normalized (absolute URLs, the
// Nginx `/api` prefix, query/hash, trailing slashes) and matched exactly, so
// lookalikes never count as auth endpoints.
const AUTH_ENDPOINTS = new Set([
  "/auth/login-with-password",
  "/auth/login-with-otp",
  "/auth/employee-login",
  "/auth/send-otp",
  "/auth/forgot-password",
  "/auth/refresh",
]);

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
// session-carrying (non-public, non-auth) request while the session is alive.
// `dead` defaults to the live module flag for the interceptor; tests pass it
// explicitly to stay pure.
export function shouldAttemptRefresh(
  status: number | undefined,
  url: unknown,
  retried: unknown,
  dead: boolean = sessionDead
): boolean {
  if (dead) return false;
  if (status !== 401) return false;
  if (retried) return false;
  // Fail-closed: without a URL there is nothing to classify, so no retry.
  if (typeof url !== "string") return false;
  if (isPublicRequest(url)) return false;
  // Covers the refresh request itself (`/auth/refresh`) too, so a failed
  // refresh can never recurse.
  if (isAuthEndpoint(url)) return false;
  return true;
}

function refreshSession() {
  if (!refreshPromise) {
    // Bare axios (no interceptors) so a failed refresh cannot recurse.
    refreshPromise = axios
      .post(API_BASE + "/auth/refresh", {}, { withCredentials: true })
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
    if (
      typeof res.config?.url === "string" &&
      isAuthEndpoint(res.config.url)
    ) {
      sessionDead = false;
    }
    return res;
  },
  async (err) => {
    const originalRequest = err.config;
    if (
      !originalRequest ||
      !shouldAttemptRefresh(
        err.response?.status,
        originalRequest?.url,
        originalRequest?._retry
      )
    ) {
      return Promise.reject(err);
    }
    originalRequest._retry = true;
    try {
      await refreshSession();
      return api(originalRequest);
    } catch (refreshError) {
      // Only a 401 from the refresh itself means the session is dead. A
      // 429/5xx/network failure is retryable: leave sessionDead alone and
      // reject so the thunk surfaces the error. Route-guard `<Auth>` owns
      // redirects — the interceptor never navigates.
      if (
        axios.isAxiosError(refreshError) &&
        refreshError.response?.status === 401
      ) {
        sessionDead = true;
      }
      return Promise.reject(refreshError);
    }
  }
);

export default api;
