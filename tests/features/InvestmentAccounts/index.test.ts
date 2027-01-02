import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parseInvestmentAccounts,
  isReconciliationTransaction,
  annualizeScheduleAmount,
  buildGroupProjection,
} from '../../../shared/features/InvestmentAccounts/index.js';

describe('parseInvestmentAccounts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns empty array when undefined, empty, or whitespace', () => {
    expect(parseInvestmentAccounts(undefined)).toEqual([]);
    expect(parseInvestmentAccounts('')).toEqual([]);
    expect(parseInvestmentAccounts('   ')).toEqual([]);
  });

  it('parses grouped multi-account configs and flat single-account shorthand', () => {
    const raw = JSON.stringify([
      {
        group: 'Person 1 TFSA',
        halfway_projection_year: 15,
        full_projection_year: 30,
        yearly_max_contribution: 7000,
        total_room_available: 50000,
        accounts: [
          { account_name: 'ATB TFSA', default_return_pct: 4.0 },
          { account_name: 'Wealthsimple TFSA', default_return_pct: 8.0, monthly_contribution: 500 },
        ],
      },
      {
        group: 'Person 2 TFSA',
        halfway_projection_year: 10,
        full_projection_year: 20,
        yearly_max_contribution: 7000,
        accounts: [{ account_name: 'Partner TFSA' }],
      },
      {
        account_name: 'Kids RESP',
        full_projection_year: 10,
        yearly_max_contribution: 2500,
        total_room_available: 50000,
        annual_contribution: 3000,
      },
    ]);

    expect(parseInvestmentAccounts(`'${raw}'`)).toEqual([
      {
        groupName: 'Person 1 TFSA',
        halfwayProjectionYear: 15,
        fullProjectionYear: 30,
        yearlyMaxContribution: 7000,
        totalRoomAvailable: 50000,
        accounts: [
          {
            accountName: 'ATB TFSA',
            defaultReturnPct: 4.0,
            monthlyContributionOverride: null,
            annualContributionOverride: null,
          },
          {
            accountName: 'Wealthsimple TFSA',
            defaultReturnPct: 8.0,
            monthlyContributionOverride: 500,
            annualContributionOverride: 6000,
          },
        ],
      },
      {
        groupName: 'Person 2 TFSA',
        halfwayProjectionYear: 10,
        fullProjectionYear: 20,
        yearlyMaxContribution: 7000,
        totalRoomAvailable: null,
        accounts: [
          {
            accountName: 'Partner TFSA',
            defaultReturnPct: 7.0,
            monthlyContributionOverride: null,
            annualContributionOverride: null,
          },
        ],
      },
      {
        groupName: 'Kids RESP',
        halfwayProjectionYear: 5,
        fullProjectionYear: 10,
        yearlyMaxContribution: 2500,
        totalRoomAvailable: 50000,
        accounts: [
          {
            accountName: 'Kids RESP',
            defaultReturnPct: 7.0,
            monthlyContributionOverride: null,
            annualContributionOverride: 3000,
          },
        ],
      },
    ]);
  });

  it('handles malformed JSON and skips invalid entries', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(parseInvestmentAccounts('{bad json')).toEqual([]);

    const mixed = JSON.stringify([
      { group: 'No Accounts', accounts: [] },
      { group: '', accounts: [{ account_name: 'X' }] },
      { account_name: 'Valid Account' },
    ]);
    const result = parseInvestmentAccounts(mixed);
    expect(result).toHaveLength(1);
    expect(result[0].groupName).toBe('Valid Account');
    expect(errSpy).toHaveBeenCalledTimes(3);
  });
});

describe('isReconciliationTransaction', () => {
  it('detects starting balance flags, reconciliation notes, and YNAB auto entries', () => {
    expect(isReconciliationTransaction({ starting_balance_flag: 1 })).toBe(true);
    expect(isReconciliationTransaction({ notes: 'Reconciliation balance adjustment' })).toBe(true);
    expect(isReconciliationTransaction({ payee_name: 'Starting Balance' })).toBe(true);
    expect(isReconciliationTransaction({ notes: 'Entered automatically by YNAB' })).toBe(true);
    expect(isReconciliationTransaction({ payee_name: 'Monthly Transfer', notes: 'TFSA deposit', starting_balance_flag: 0 })).toBe(false);
  });
});

describe('annualizeScheduleAmount', () => {
  const now = new Date(2027, 0, 15);

  it('annualizes transfer schedules leaving checking into target account', () => {
    const monthly = annualizeScheduleAmount(
      {
        account_id: 'checking',
        payee_transfer_acct: 'tfsa_1',
        raw_amount: -40000, // -$400 outflow from checking -> +$400 into TFSA
        raw_date: JSON.stringify({ frequency: 'monthly', interval: 1, start: '2026-01-01' }),
      },
      'tfsa_1',
      now
    );
    expect(monthly).toBe(4800);

    const biweekly = annualizeScheduleAmount(
      {
        account_id: 'checking',
        payee_transfer_acct: 'tfsa_1',
        raw_amount: -25000,
        raw_date: JSON.stringify({ frequency: 'weekly', interval: 2, start: '2026-01-02' }),
      },
      'tfsa_1',
      now
    );
    expect(biweekly).toBe(6500);

    const semimonthly = annualizeScheduleAmount(
      {
        account_id: 'checking',
        payee_transfer_acct: 'tfsa_1',
        raw_amount: -20000,
        raw_date: JSON.stringify({
          frequency: 'monthly',
          interval: 1,
          patterns: [{ value: 1, type: 'day' }, { value: 15, type: 'day' }],
          start: '2026-01-01',
        }),
      },
      'tfsa_1',
      now
    );
    expect(semimonthly).toBe(4800);
  });

  it('annualizes direct deposits and range amounts, and ignores outflows/one-offs/ended schedules', () => {
    const directRange = annualizeScheduleAmount(
      {
        account_id: 'rrsp_1',
        payee_transfer_acct: null,
        raw_amount: JSON.stringify({ num1: 40000, num2: 60000 }), // midpoint $500
        raw_date: JSON.stringify({ frequency: 'yearly', interval: 1, start: '2026-02-01' }),
      },
      'rrsp_1',
      now
    );
    expect(directRange).toBe(500);

    // Outflow from investment account ignored
    expect(
      annualizeScheduleAmount(
        {
          account_id: 'rrsp_1',
          payee_transfer_acct: null,
          raw_amount: -50000,
          raw_date: JSON.stringify({ frequency: 'monthly', interval: 1, start: '2026-01-01' }),
        },
        'rrsp_1',
        now
      )
    ).toBe(0);

    // One-off date string ignored
    expect(
      annualizeScheduleAmount(
        {
          account_id: 'rrsp_1',
          payee_transfer_acct: null,
          raw_amount: 50000,
          raw_date: '2027-02-01',
        },
        'rrsp_1',
        now
      )
    ).toBe(0);

    // Ended schedule ignored
    expect(
      annualizeScheduleAmount(
        {
          account_id: 'rrsp_1',
          payee_transfer_acct: null,
          raw_amount: 50000,
          raw_date: JSON.stringify({ frequency: 'monthly', start: '2025-01-01', endMode: 'on_date', endDate: '2026-12-31' }),
        },
        'rrsp_1',
        now
      )
    ).toBe(0);
  });
});

describe('buildGroupProjection', () => {
  it('computes multi-account projections with custom halfway/full years and overrides', () => {
    const result = buildGroupProjection(
      [
        { accountName: 'Account A', currentBalance: 10000, annualContribution: 1000, defaultReturnPct: 5 },
        { accountName: 'Account B', currentBalance: 5000, annualContribution: 0, defaultReturnPct: 10 },
      ],
      1,
      2,
      { 'Account A': 10 },
      2027
    );

    expect(result.years).toEqual([2027, 2028, 2029]);
    // Account A @ 10% + $1000: 10000 -> 12000 -> 14200
    expect(result.forecastData['Account A'][0]).toBeCloseTo(10000);
    expect(result.forecastData['Account A'][1]).toBeCloseTo(12000);
    expect(result.forecastData['Account A'][2]).toBeCloseTo(14200);
    // Account B @ 10% + $0: 5000 -> 5500 -> 6050
    expect(result.forecastData['Account B'][0]).toBeCloseTo(5000);
    expect(result.forecastData['Account B'][1]).toBeCloseTo(5500);
    expect(result.forecastData['Account B'][2]).toBeCloseTo(6050);
    expect(result.totalCurrent).toBeCloseTo(15000);
    expect(result.totalHalfway).toBeCloseTo(17500);
    expect(result.totalFinal).toBeCloseTo(20250);
  });
});
