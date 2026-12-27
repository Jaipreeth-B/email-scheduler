"use client";

import { useCallback, useEffect, useState } from "react";
import { api, apiErrorMessage } from "@/lib/api";

const POLL_MS = 10_000;

/**
 * Fetch a list from the backend, re-fetching every 10 s and whenever
 * `refreshKey` changes (e.g. after a campaign is created).
 *
 * The next poll is scheduled only after the current request settles, so slow
 * responses can never overlap or arrive out of order. Cleanup aborts the
 * in-flight request.
 */
export function useEmailList<T>(path: string, refreshKey: number) {
  const [data, setData] = useState<T[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;

    const load = async () => {
      controller = new AbortController();
      try {
        const res = await api.get<T[]>(path, { signal: controller.signal });
        if (cancelled) return;
        setData(res.data);
        setTotal(Number(res.headers["x-total-count"]) || res.data.length);
        setError("");
      } catch (err) {
        if (!cancelled) setError(apiErrorMessage(err, "Failed to load emails."));
      } finally {
        if (!cancelled) {
          setIsRefreshing(false);
          timer = setTimeout(load, POLL_MS);
        }
      }
    };

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller?.abort();
    };
  }, [path, refreshKey, tick]);

  const refresh = useCallback(() => {
    setIsRefreshing(true);
    setTick((t) => t + 1);
  }, []);

  return { data, total, error, isLoading: data === null && !error, isRefreshing, refresh };
}
