import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  getCanadianMonthlyRate,
  calculateCanadianMonthlyPayment,
  calculateRemainingAmortizationMonths,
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

  it('computes effective remaining amortization after prepayments', () => {
    const rate = 5.0;
    const minPayment = calculateCanadianMonthlyPayment(500000, rate, 300);
    const monthlyRate = getCanadianMonthlyRate(rate);

    // Simulate 60 months of minimum-only payments
    let balance = 500000;
    for (let m = 0; m < 60; m++) {
      balance -= minPayment - balance * monthlyRate;
    }
    expect(calculateRemainingAmortizationMonths(balance, rate, minPayment, 240)).toBe(240);

    // With a much lower prepaid balance, remaining amortization drops well below 180 months
    expect(calculateRemainingAmortizationMonths(300000, rate, minPayment, 240)).toBeLessThan(180);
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
    // Term 2's 20% prepayments permanently shorten remaining amortization below the 15-year (180 mo) contractual mark
    expect(sim.remainingAmortizationMonthsAtRenewal).toBeLessThan(180);
    expect(sim.renewalExtraMonthly).toBeCloseTo(sim.renewalMinPayment * 0.2, 2);
    expect(sim.renewalTotalPayment).toBeCloseTo(sim.renewalMinPayment * 1.2, 2);
    // Preserving shortened amortization at renewals saves ~5 years (59 mos) and ~$59.5k in interest
    expect(sim.monthsSaved).toBeGreaterThanOrEqual(48);
    expect(sim.totalInterestSaved).toBeGreaterThan(59000);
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

  it('supports setting projected extra monthly payments to $0 via termOverrides', () => {
    const now = new Date(2027, 0, 1);
    const defaultSim = simulateCanadianMortgage(baseConfig, null, {
      renewalRatePct: 4.5,
      renewalTopUpPct: 20,
      now,
    });
    const zeroExtraSim = simulateCanadianMortgage(baseConfig, null, {
      renewalRatePct: 4.5,
      renewalTopUpPct: 20,
      termOverrides: {
        3: { extraMonthly: 0 },
        4: { extraMonthly: 0 },
        5: { extraMonthly: 0 },
      },
      now,
    });

    const projected = zeroExtraSim.termSummaries.filter(t => t.isProjected);
    expect(projected.length).toBeGreaterThan(0);
    for (const term of projected) {
      expect(term.extraMonthly).toBe(0);
    }

    const lastTerm = zeroExtraSim.termSummaries[zeroExtraSim.termSummaries.length - 1];
    expect(lastTerm.paidOffInTerm).toBe(true);
    expect(lastTerm.endDate).toBe(zeroExtraSim.acceleratedPayoffDate);
    // Even with $0 extra in Terms 3-5, Term 2's prepayments permanently saved >12 months vs baseline
    expect(zeroExtraSim.monthsSaved).toBeGreaterThan(12);
    expect(zeroExtraSim.acceleratedPayoffDate < zeroExtraSim.baselinePayoffDate).toBe(true);
    expect(zeroExtraSim.acceleratedPayoffDate > defaultSim.acceleratedPayoffDate).toBe(true);
    expect(zeroExtraSim.renewalExtraMonthly).toBe(0);
    expect(zeroExtraSim.renewalTopUpPct).toBe(0);
    expect(zeroExtraSim.totalInterestSaved).toBeLessThan(defaultSim.totalInterestSaved);
  });

  it('applies custom per-term rates and higher extra payments, updating payoff date and next renewal metrics', () => {
    const now = new Date(2027, 0, 1);
    const defaultSim = simulateCanadianMortgage(baseConfig, null, {
      renewalRatePct: 4.5,
      renewalTopUpPct: 20,
      now,
    });

    const customSim = simulateCanadianMortgage(baseConfig, null, {
      renewalRatePct: 4.5,
      renewalTopUpPct: 20,
      termOverrides: {
        3: { ratePct: 3.75, extraMonthly: 1800 },
        4: { ratePct: 4.25, extraMonthly: 2200 },
        5: { ratePct: 4.0, extraMonthly: 0 },
      },
      now,
    });

    const term3 = customSim.termSummaries.find(t => t.termNumber === 3);
    expect(term3).toBeDefined();
    expect(term3?.ratePct).toBe(3.75);
    expect(term3?.extraMonthly).toBe(1800);

    // Next renewal metrics reflect Term 3 overrides
    expect(customSim.renewalRatePct).toBe(3.75);
    expect(customSim.renewalExtraMonthly).toBe(1800);
    expect(customSim.renewalMinPayment).toBeCloseTo(term3!.minPayment, 2);
    expect(customSim.renewalTotalPayment).toBeCloseTo(term3!.minPayment + 1800, 2);
    expect(customSim.renewalTopUpPct).toBeCloseTo((1800 / term3!.minPayment) * 100, 4);

    // Higher extra payments pay off earlier, before Term 5 starts
    expect(customSim.termSummaries.some(t => t.termNumber === 5)).toBe(false);
    const lastTerm = customSim.termSummaries[customSim.termSummaries.length - 1];
    expect(lastTerm.termNumber).toBe(4);
    expect(lastTerm.paidOffInTerm).toBe(true);
    expect(lastTerm.monthsPaid).toBeLessThan(60);
    expect(lastTerm.endDate).toBe(customSim.acceleratedPayoffDate);
    expect(customSim.acceleratedPayoffDate < defaultSim.acceleratedPayoffDate).toBe(true);
    expect(customSim.monthsSaved).toBeGreaterThan(defaultSim.monthsSaved);
    expect(customSim.totalInterestSaved).toBeGreaterThan(defaultSim.totalInterestSaved);
  });
});
