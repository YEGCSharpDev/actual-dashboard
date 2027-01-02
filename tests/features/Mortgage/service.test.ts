import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MortgageService } from '../../../backend/src/features/Mortgage/service.js';
import type { IDbClient } from '../../../backend/src/infrastructure/db/IDbClient.js';
import type { MortgageConfig } from '../../../shared/types/Mortgage.js';

describe('MortgageService', () => {
  let mockDbClient: IDbClient;

  const sampleConfig: MortgageConfig = {
    accountName: 'Mortgage',
    openDate: '2020-01-01',
    originalPrincipal: 500000,
    purchasePrice: 560000,
    amortizationYears: 25,
    termYears: 5,
    prepaymentPrivilegePct: 20,
    defaultRenewalRatePct: 4.5,
    terms: [
      { ratePct: 2.5, extraMonthly: 0, monthlyPaymentOverride: null },
      { ratePct: 5.0, extraMonthly: 500, monthlyPaymentOverride: null },
    ],
  };

  beforeEach(() => {
    mockDbClient = { query: vi.fn() };
  });

  it('returns unconfigured payload with 0 DB queries when mortgage config is null', async () => {
    const service = new MortgageService(mockDbClient, null, () => new Date(2027, 0, 1));
    const result = await service.getMortgageData();

    expect(result.hasMortgage).toBe(false);
    expect(result.simulation).toBeNull();
    expect(vi.mocked(mockDbClient.query)).not.toHaveBeenCalled();
  });

  it('anchors simulation to negative Actual Mortgage liability balance', async () => {
    vi.mocked(mockDbClient.query).mockResolvedValueOnce([
      { id: 'acc_mort', name: 'Mortgage', balance_current: -39500000 }, // -$395,000 owed
    ]);

    const service = new MortgageService(mockDbClient, sampleConfig, () => new Date(2027, 0, 1));
    const result = await service.getMortgageData();

    expect(result.hasMortgage).toBe(true);
    expect(result.accountFound).toBe(true);
    expect(result.currentBalance).toBe(395000);
    expect(result.simulation?.principalPaidSoFar).toBe(105000);
  });

  it('falls back to simulated balance when Mortgage account is missing', async () => {
    vi.mocked(mockDbClient.query).mockResolvedValueOnce([]);

    const service = new MortgageService(mockDbClient, sampleConfig, () => new Date(2027, 0, 1));
    const result = await service.getMortgageData();

    expect(result.hasMortgage).toBe(true);
    expect(result.accountFound).toBe(false);
    expect(result.currentBalance).toBeGreaterThan(0);
    expect(result.simulation).not.toBeNull();
  });
});
