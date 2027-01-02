/**
 * @file frontend/src/features/Mortgage/api.ts
 * @description Client API integration for the Mortgage Payoff Calculator vertical slice.
 */

import { useState, useEffect } from 'react';
import type { MortgagePayload } from '@shared/types/Mortgage';

const API_BASE_URL = '/api';

export const fetchMortgageData = async (): Promise<MortgagePayload> => {
  const response = await fetch(`${API_BASE_URL}/mortgage`);
  if (!response.ok) {
    throw new Error('Failed to fetch mortgage data');
  }
  return response.json();
};

export function useMortgage(lastSyncTime: string | null) {
  const [data, setData] = useState<MortgagePayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    async function loadData() {
      setLoading(true);
      setError(null);
      try {
        const result = await fetchMortgageData();
        if (mounted) {
          setData(result);
        }
      } catch (err: unknown) {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Error loading mortgage data');
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    loadData();

    return () => {
      mounted = false;
    };
  }, [lastSyncTime]);

  return { data, loading, error };
}
