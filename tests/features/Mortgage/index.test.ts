import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getCanadianMonthlyRate,
  calculateCanadianMonthlyPayment,
  parseMortgageConfig,
  simulateCanadianMortgage,
} from '../../../shared/features/Mortgage/index.js';
import type { MortgageConfig } from '../../../shared/types/Mortgage.js';

describe('Canadian mortgage compounding math', () => {
  it('computes official Canadian semi-annual compounding monthly rate and payment', () => {
    // Official Canadian benchmark: $500,000 @ 5.00% fixed, 25-year amortization
    // Effective monthly rate = (1 + 0.05/2)^(2/12) - 1 ≈ 0.004123915465...
    // Monthly payment ≈ $2,908.02 (NOT US monthly-compounded $2,922.95!)
    const monthlyRate = getCanadianMonthlyRate(5.0);
    expect(monthlyRate).toBeCloseTo(0.0041239155, 8);

    const payment = calculateCanadianMonthlyPayment(500000, 5.0, 300);
    expect(payment).toBeCloseTo(2908.02, 2);
  });

  it('handles 0% interest rate gracefully', () => {
    expect(getCanadianMonthlyRate(0)).toBe(0);
    expect(calculateCanadianMonthlyPayment(120000, 0, 120)).toBeCloseTo(1000, 2);
  });
});

describe('parseMortgageConfig', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null when unset, empty, or invalid', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(parseMortgageConfig(undefined)).toBeNull();
    expect(parseMortgageConfig('')).toBeNull();
    expect(parseMortgageConfig('{bad')).toBeNull();
    expect(parseMortgageConfig('{"open_date":"2020-01-01","original_principal":0,"terms":[{"rate_pct":3}]}')).toBeNull();
    expect(parseMortgageConfig('{"open_date":"2020-01-01","original_principal":400000,"terms":[]}')).toBeNull();
    expect(errSpy).toHaveBeenCalled();
  });

  it('parses valid quoted config and applies Canadian defaults', () => {
    const raw =
      '\'{"open_date":"2020-06-01","original_principal":450000,"purchase_price":500000,"terms":[{"rate_pct":2.89,"extra_monthly":0},{"rate_pct":4.99,"extra_monthly":500}]}\'';
    expect(parseMortgageConfig(raw)).toEqual({
      accountName: 'Mortgage',
      openDate: '2020-06-01',
      originalPrincipal: 450000,
      purchasePrice: 500000,
      amortizationYears: 25,
      termYears: 5,
      prepaymentPrivilegePct: 20,
      defaultRenewalRatePct: 4.99,
      terms: [
        { ratePct: 2.89, extraMonthly: 0, monthlyPaymentOverride: null },
        { ratePct: 4.99, extraMonthly: 500, monthlyPaymentOverride: null },
      ],
    });
  });
});

describe('simulateCanadianMortgage', () => {
  const baseConfig: MortgageConfig = {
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
      { ratePct: 5.0, extraMonthly: 550, monthlyPaymentOverride: null },
    ],
  };

  it('simulates multi-term 5-year renewals with on-track 20% prepayment and interest savings', () => {
    // At Jan 2027, we are 7 years (84 months) into the 25-year mortgage -> Term 2 (months 60..119)
    const now = new Date(2027, 0, 1);

    // First run without extra to know exact contractual minimum payment in Term 2
    const minOnlyConfig: MortgageConfig = {
      ...baseConfig,
      terms: [
        { ratePct: 2.5, extraMonthly: 0, monthlyPaymentOverride: null },
        { ratePct: 5.0, extraMonthly: 0, monthlyPaymentOverride: null },
      ],
    };
    const minOnlySim = simulateCanadianMortgage(minOnlyConfig, null, { renewalRatePct: 4.5, renewalTopUpPct: 0, now });
    const exact20PctExtra = minOnlySim.currentMinPayment * 0.2;

    const acceleratedConfig: MortgageConfig = {
      ...baseConfig,
      terms: [
        { ratePct: 2.5, extraMonthly: 0, monthlyPaymentOverride: null },
        { ratePct: 5.0, extraMonthly: exact20PctExtra, monthlyPaymentOverride: null },
      ],
    };

    const sim = simulateCanadianMortgage(acceleratedConfig, null, {
      renewalRatePct: 4.5,
      renewalTopUpPct: 20,
      now,
    });

    expect(sim.currentTermNumber).toBe(2);
    expect(sim.prepaymentStatus).toBe('on-track');
    expect(sim.isOnTrackForPrepayment).toBe(true);
    expect(sim.nextRenewalDate).toBe('2030-01-01');
    expect(sim.monthsUntilRenewal).toBe(36);
    expect(sim.remainingAmortizationMonthsAtRenewal).toBe(180); // 15 years left
    expect(sim.renewalExtraMonthly).toBeCloseTo(sim.renewalMinPayment * 0.2, 2);
    expect(sim.renewalTotalPayment).toBeCloseTo(sim.renewalMinPayment * 1.2, 2);
    // Re-amortizing at each 5-year renewal lowers contractual min payment each term,
    // saving 10 months and ~$37.7k in interest on the accelerated 20% top-up path.
    expect(sim.monthsSaved).toBe(10);
    expect(sim.totalInterestSaved).toBeGreaterThan(37000);
    expect(sim.acceleratedPayoffDate < sim.baselinePayoffDate).toBe(true);
    expect(sim.termSummaries.some(t => t.isCurrent)).toBe(true);
    expect(sim.termSummaries.some(t => t.isProjected)).toBe(true);
  });

  it('anchors projections to live Actual balance and detects below-target / above-limit statuses', () => {
    const now = new Date(2027, 0, 1);
    const liveLowerBalance = 320000;

    const belowSim = simulateCanadianMortgage(
      {
        ...baseConfig,
        terms: [
          { ratePct: 2.5, extraMonthly: 0, monthlyPaymentOverride: null },
          { ratePct: 5.0, extraMonthly: 100, monthlyPaymentOverride: null },
        ],
      },
      liveLowerBalance,
      { renewalRatePct: 4.5, renewalTopUpPct: 20, now }
    );

    expect(belowSim.currentBalance).toBe(liveLowerBalance);
    expect(belowSim.principalPaidSoFar).toBe(180000);
    expect(belowSim.prepaymentStatus).toBe('below-target');
    expect(belowSim.isOnTrackForPrepayment).toBe(false);

    const aboveSim = simulateCanadianMortgage(
      {
        ...baseConfig,
        terms: [
          { ratePct: 2.5, extraMonthly: 0, monthlyPaymentOverride: null },
          { ratePct: 5.0, extraMonthly: 1500, monthlyPaymentOverride: null },
        ],
      },
      liveLowerBalance,
      { renewalRatePct: 4.5, renewalTopUpPct: 20, now }
    );
    expect(aboveSim.prepaymentStatus).toBe('above-limit');
  });
});
