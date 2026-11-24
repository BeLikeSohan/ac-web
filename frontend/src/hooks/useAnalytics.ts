import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import type { AnalyticsSummary } from '../lib/types';

export const ANALYTICS_REFRESH_MS = 60_000;
export const RANGE_OPTIONS = [7, 30, 90] as const;
export type RangeDays = (typeof RANGE_OPTIONS)[number];

/** Today's calendar date in Asia/Dhaka, matching the backend's day buckets. */
export function dhakaToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(now);
}

export function rangeFor(days: number, now = new Date()): { from: string; to: string } {
  const to = dhakaToday(now);
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - (days - 1) * 86_400_000).toISOString().slice(0, 10);
  return { from, to };
}

export function useAnalytics(storeId: string, days: RangeDays) {
  const { from, to } = rangeFor(days);
  return useQuery({
    queryKey: ['analytics', storeId, from, to],
    queryFn: () => api<AnalyticsSummary>(`/api/stores/${storeId}/analytics/summary?from=${from}&to=${to}`),
    placeholderData: keepPreviousData,
    refetchInterval: ANALYTICS_REFRESH_MS,
  });
}
