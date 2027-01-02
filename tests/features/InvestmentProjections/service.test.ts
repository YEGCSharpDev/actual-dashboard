import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InvestmentProjectionsService } from '../../../backend/src/features/InvestmentProjections/service.js';
import type { IDbClient } from '../../../backend/src/infrastructure/db/IDbClient.js';
import type { InvestmentGroupConfig } from '../../../shared/types/InvestmentProjections.js';

describe('InvestmentProjectionsService', () => {
  let mockDbClient: IDbClient;

  beforeEach(() => {
    mockDbClient = { query: vi.fn() };
  });

  it('returns empty payload when no investment groups are configured', async () => {
    const service = new InvestmentProjectionsService(mockDbClient, []);
    const result = await service.getProjectionsData();

    expect(result).toEqual({ hasInvestments: false, groups: [] });
    expect(vi.mocked(mockDbClient.query)).not.toHaveBeenCalled();
  });

  it('aggregates grouped accounts, filters reconciliation/YNAB transactions, and applies schedules vs overrides', async () => {
    const groups: InvestmentGroupConfig[] = [
      {
        groupName: 'Person 1 TFSA',
        halfwayProjectionYear: 1,
        fullProjectionYear: 2,
        yearlyMaxContribution: 7000,
        totalRoomAvailable: 20000,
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
        halfwayProjectionYear: 1,
        fullProjectionYear: 2,
        yearlyMaxContribution: 7000,
        totalRoomAvailable: null,
        accounts: [
          {
            accountName: 'Partner TFSA',
            defaultReturnPct: 6.0,
            monthlyContributionOverride: null,
            annualContributionOverride: null,
          },
        ],
      },
    ];

    const queryMock = vi.mocked(mockDbClient.query);
    queryMock
      // 1. Accounts & balances
      .mockResolvedValueOnce([
        { id: 'acc_atb', name: 'ATB TFSA', offbudget: 1, closed: 0, balance_current: 2000000 },
        { id: 'acc_ws', name: 'Wealthsimple TFSA', offbudget: 1, closed: 0, balance_current: 1500000 },
        { id: 'acc_p2', name: 'Partner TFSA', offbudget: 1, closed: 0, balance_current: 1000000 },
      ])
      // 2. Current-year transactions
      .mockResolvedValueOnce([
        { account_id: 'acc_atb', date: '20270105', amount: 40000, notes: 'Monthly contribution', starting_balance_flag: 0, payee_name: 'Checking' },
        { account_id: 'acc_atb', date: '20270106', amount: 500000, notes: 'Reconciliation balance adjustment', starting_balance_flag: 0, payee_name: null },
        { account_id: 'acc_ws', date: '20270110', amount: 100000, notes: null, starting_balance_flag: 0, payee_name: 'Checking' },
        { account_id: 'acc_ws', date: '20270101', amount: 1200000, notes: 'Entered automatically by YNAB', starting_balance_flag: 0, payee_name: 'Starting Balance' },
        { account_id: 'acc_p2', date: '20270112', amount: 60000, notes: 'Contribution', starting_balance_flag: 0, payee_name: 'Checking' },
        { account_id: 'acc_p2', date: '20270101', amount: 900000, notes: null, starting_balance_flag: 1, payee_name: null },
      ])
      // 3. Active schedules
      .mockResolvedValueOnce([
        // ATB TFSA transfer: $400/mo -> $4,800/yr
        {
          account_id: 'checking',
          payee_transfer_acct: 'acc_atb',
          raw_amount: -40000,
          raw_date: JSON.stringify({ frequency: 'monthly', interval: 1, start: '2026-01-01' }),
        },
        // Wealthsimple TFSA schedule exists, but config override ($6,000/yr) should win
        {
          account_id: 'checking',
          payee_transfer_acct: 'acc_ws',
          raw_amount: -20000,
          raw_date: JSON.stringify({ frequency: 'monthly', interval: 1, start: '2026-01-01' }),
        },
      ]);

    const service = new InvestmentProjectionsService(mockDbClient, groups, () => new Date(2027, 0, 15));
    const result = await service.getProjectionsData();

    expect(result.hasInvestments).toBe(true);
    expect(result.groups).toHaveLength(2);

    const p1 = result.groups[0];
    expect(p1.groupName).toBe('Person 1 TFSA');
    expect(p1.ytdTotal).toBe(1400); // $400 ATB + $1,000 WS (reconciliation & YNAB skipped)
    expect(p1.yearlyRemaining).toBe(5600);
    expect(p1.totalRoomAvailable).toBe(20000);
    expect(p1.totalRoomRemaining).toBe(18600);
    expect(p1.accounts[0].annualContribution).toBe(4800);
    expect(p1.accounts[0].contributionSource).toBe('schedule');
    expect(p1.accounts[1].annualContribution).toBe(6000);
    expect(p1.accounts[1].contributionSource).toBe('config');
    expect(p1.velocityChart).not.toBeNull();
    expect(p1.projection.totalCurrent).toBe(35000);

    const p2 = result.groups[1];
    expect(p2.groupName).toBe('Person 2 TFSA');
    expect(p2.ytdTotal).toBe(600);
    expect(p2.totalRoomAvailable).toBeNull();
    expect(p2.totalRoomRemaining).toBeNull();
    expect(p2.totalRoomProgressPct).toBeNull();
    expect(p2.accounts[0].annualContribution).toBe(0);
    expect(p2.accounts[0].contributionSource).toBe('none');
  });

  it('gracefully handles missing v_schedules view', async () => {
    const groups: InvestmentGroupConfig[] = [
      {
        groupName: 'Solo RESP',
        halfwayProjectionYear: 5,
        fullProjectionYear: 10,
        yearlyMaxContribution: 2500,
        totalRoomAvailable: 50000,
        accounts: [
          {
            accountName: 'Missing Account',
            defaultReturnPct: 5.0,
            monthlyContributionOverride: null,
            annualContributionOverride: null,
          },
        ],
      },
    ];

    const queryMock = vi.mocked(mockDbClient.query);
    queryMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockRejectedValueOnce(new Error('no such table: v_schedules'));

    const service = new InvestmentProjectionsService(mockDbClient, groups, () => new Date(2027, 0, 15));
    const result = await service.getProjectionsData();

    expect(result.groups[0].accounts[0].found).toBe(false);
    expect(result.groups[0].accounts[0].contributionSource).toBe('none');
    expect(result.groups[0].velocityChart).toBeNull();
  });
});
