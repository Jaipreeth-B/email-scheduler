import axios from "axios";

// 60 s: a free Render service can take about a minute to wake up.
/** All browser calls go through the session-checked Next.js proxy, never straight to Express. */
export const api = axios.create({ baseURL: "/api/backend", timeout: 60_000 });

/** Pull a human-readable message out of an axios/unknown error. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError<{ error?: string }>(err)) {
    return err.response?.data?.error ?? err.message ?? fallback;
  }
  return fallback;
}
