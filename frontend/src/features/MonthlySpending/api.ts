/**
 * @file frontend/src/features/MonthlySpending/api.ts
 * @description Frontend API client wrapper and React hook for fetching monthly spending analytics.
 * This file serves as the API Layer (Client) in the Vertical Slice Architecture.
 */

import { useState, useEffect, useCallback } from 'react';
import type { MonthlySpendingPayload } from '@shared/types/MonthlySpending';

const API_BASE_URL = '';

/**
 * Sends a GET request to the backend server to fetch aggregated monthly income and expenses.
 * 
 * @param month The month to fetch in YYYY-MM format.
 * @returns A promise resolving to the MonthlySpendingPayload.
 * @throws An error if the server response is not successful.
 */
export async function fetchMonthlySpending(month: string): Promise<MonthlySpendingPayload> {
  const url = `${API_BASE_URL}/api/monthly-spending?month=${encodeURIComponent(month)}`;
  const response = await fetch(url);
  
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error || `Failed to fetch monthly spending analytics (HTTP ${response.status})`);
  }
  
  return response.json() as Promise<MonthlySpendingPayload>;
}

/**
 * A custom React hook that encapsulates the state management, loading states,
 * and error handling for fetching monthly spending data.
 * 
 * @param month The month to fetch in YYYY-MM format.
 * @returns An object containing the fetched data, loading flag, error message, and a refetch function.
 */
export function useMonthlySpending(month: string, lastSyncTime: string | null = null) {
  const [data, setData] = useState<MonthlySpendingPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState<number>(0);

  // Re-fetch automatically whenever the month, sync time, or manual reload token changes.
  useEffect(() => {
    if (!month) return;
    let mounted = true;

    fetchMonthlySpending(month)
      .then(payload => {
        if (mounted) {
          setData(payload);
          setError(null);
        }
      })
      .catch((err: unknown) => {
        console.error('[MonthlySpending Hook] Fetch error:', err);
        if (mounted) {
          setError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (mounted) {
          setLoading(false);
        }
      });

    return () => {
      mounted = false;
    };
  }, [month, lastSyncTime, reloadToken]);

  // Explicit refetch method to trigger manual updates (e.g. after database syncs)
  const refetch = useCallback(() => {
    if (month) {
      setLoading(true);
      setError(null);
      setReloadToken(prev => prev + 1);
    }
  }, [month]);

  return {
    data,
    loading,
    error,
    refetch
  };
}
