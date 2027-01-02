/**
 * @file backend/src/features/InvestmentProjections/service.ts
 * @description Service for env-driven investment groups: balances, YTD contributions
 * (excluding starting balances and reconciliation adjustments), schedule-derived
 * recurring contributions, velocity charts, and compound growth projections.
 */

import type { IDbClient } from '../../infrastructure/db/IDbClient.js';
import { defaultDbClient } from '../../db/client.js';
import type {
  ContributionSource,
  InvestmentAccountSnapshot,
  InvestmentGroupConfig,
  InvestmentGroupPayload,
  InvestmentProjectionsPayload,
  VelocityChartData,
  VelocityChartDataset,
} from '@shared/types/InvestmentProjections';
import { investmentConfig } from '../../../../shared/config/env.js';
import {
  annualizeScheduleAmount,
  buildGroupProjection,
  isReconciliationTransaction,
} from '../../../../shared/features/InvestmentAccounts/index.js';

interface AccountBalanceRow {
  id: string;
  name: string;
  offbudget: number;
  closed: number;
  balance_current: number;
}

interface ContributionTxRow {
  account_id: string | null;
  date: string | number | null;
  amount: number;
  notes: string | null;
  starting_balance_flag: number | null;
  payee_name: string | null;
}

interface ScheduleRow {
  account_id: string | null;
  payee_transfer_acct: string | null;
  raw_amount: number | string | null;
  raw_date: string | null;
}

const CHART_COLORS = ['#6366f1', '#10b981', '#3b82f6', '#f59e0b', '#ec4899'];

function formatDateIso(rawDate: string | number | null): string {
  if (!rawDate) return '';
  const str = String(rawDate);
  if (str.length === 8) {
    return `${str.substring(0, 4)}-${str.substring(4, 6)}-${str.substring(6, 8)}`;
  }
  return str;
}

function buildVelocityChart(
  accountNames: string[],
  dailyByAccount: Map<string, Map<string, number>>
): VelocityChartData | null {
  const allDatesSet = new Set<string>();
  for (const dateMap of dailyByAccount.values()) {
    for (const d of dateMap.keys()) {
      allDatesSet.add(d);
    }
  }
  if (allDatesSet.size === 0) return null;

  const dates = Array.from(allDatesSet).sort((a, b) => a.localeCompare(b));
  const datasets: VelocityChartDataset[] = accountNames.map((accountName, idx) => {
    const dateMap = dailyByAccount.get(accountName);
    const dataPoints: number[] = [];
    let runningSum = 0;

    for (const date of dates) {
      runningSum += dateMap?.get(date) ?? 0;
      dataPoints.push(runningSum);
    }

    const color = CHART_COLORS[idx % CHART_COLORS.length];
    return {
      label: accountName,
      data: dataPoints,
      borderColor: color,
      backgroundColor: `${color}15`,
      fill: true,
      tension: 0.15,
      borderWidth: 2,
      pointRadius: 2,
    };
  });

  const labels = dates.map(d => {
    const [y, m, day] = d.split('-').map(Number);
    if (!y || !m || !day) return d;
    return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  });

  return { labels, datasets };
}

export class InvestmentProjectionsService {
  constructor(
    private db: IDbClient = defaultDbClient,
    private groups: InvestmentGroupConfig[] = investmentConfig.groups,
    private now: () => Date = () => new Date()
  ) {}

  public async getProjectionsData(): Promise<InvestmentProjectionsPayload> {
    if (this.groups.length === 0) {
      return {
        hasInvestments: false,
        groups: [],
      };
    }

    const referenceNow = this.now();
    const currentYear = referenceNow.getFullYear();
    const startDate = `${currentYear}0101`;

    const rawAccounts = await this.db.query<AccountBalanceRow>(`
      SELECT
        a.id,
        a.name,
        a.offbudget,
        a.closed,
        COALESCE(SUM(t.amount), 0) as balance_current
      FROM accounts a
      LEFT JOIN v_transactions t ON a.id = t.account AND t.tombstone = 0 AND t.is_parent = 0
      WHERE a.tombstone = 0 AND a.closed = 0
      GROUP BY a.id, a.name, a.offbudget, a.closed
    `);

    const rawTransactions = await this.db.query<ContributionTxRow>(`
      SELECT
        t.account as account_id,
        t.date,
        t.amount,
        t.notes,
        t.starting_balance_flag,
        p.name as payee_name
      FROM v_transactions t
      LEFT JOIN payees p ON t.payee = p.id
      WHERE t.tombstone = 0
        AND t.is_parent = 0
        AND t.date >= ?
    `, [startDate]);

    let rawSchedules: ScheduleRow[] = [];
    try {
      rawSchedules = await this.db.query<ScheduleRow>(`
        SELECT
          s._account as account_id,
          p.transfer_acct as payee_transfer_acct,
          s._amount as raw_amount,
          s._date as raw_date
        FROM v_schedules s
        LEFT JOIN payees p ON s._payee = p.id
        WHERE s.tombstone = 0
          AND s.completed = 0
      `);
    } catch {
      // Gracefully degrade if v_schedules is unavailable in older/minimal SQLite schemas
      rawSchedules = [];
    }

    // Index open accounts by case-insensitive trimmed name
    const accountByName = new Map<string, AccountBalanceRow>();
    for (const acc of rawAccounts) {
      accountByName.set(acc.name.trim().toLowerCase(), acc);
    }

    // Index non-reconciliation positive inflows (contributions) for current year by account ID
    const txByAccountId = new Map<string, Array<{ date: string; amountDollars: number }>>();
    for (const tx of rawTransactions) {
      if (!tx.account_id || tx.amount <= 0) continue;
      if (isReconciliationTransaction(tx)) continue;
      const dateStr = formatDateIso(tx.date);
      if (!dateStr) continue;
      const list = txByAccountId.get(tx.account_id) ?? [];
      list.push({ date: dateStr, amountDollars: tx.amount / 100.0 });
      txByAccountId.set(tx.account_id, list);
    }

    const groupsPayload: InvestmentGroupPayload[] = this.groups.map(group => {
      const dailyByAccount = new Map<string, Map<string, number>>();
      let ytdTotal = 0;

      const accounts: InvestmentAccountSnapshot[] = group.accounts.map(accCfg => {
        const matched = accountByName.get(accCfg.accountName.trim().toLowerCase());
        const currentBalance = matched ? matched.balance_current / 100.0 : 0;

        let ytdContribution = 0;
        let scheduleAnnual = 0;

        if (matched) {
          const contribs = txByAccountId.get(matched.id) ?? [];
          const dateMap = new Map<string, number>();
          for (const c of contribs) {
            ytdContribution += c.amountDollars;
            dateMap.set(c.date, (dateMap.get(c.date) ?? 0) + c.amountDollars);
          }
          if (dateMap.size > 0) {
            dailyByAccount.set(accCfg.accountName, dateMap);
          }

          for (const schedule of rawSchedules) {
            scheduleAnnual += annualizeScheduleAmount(schedule, matched.id, referenceNow);
          }
        }

        ytdTotal += ytdContribution;

        let annualContribution = 0;
        let contributionSource: ContributionSource = 'none';
        if (accCfg.annualContributionOverride !== null) {
          annualContribution = accCfg.annualContributionOverride;
          contributionSource = 'config';
        } else if (scheduleAnnual > 0) {
          annualContribution = scheduleAnnual;
          contributionSource = 'schedule';
        }

        return {
          accountName: accCfg.accountName,
          found: Boolean(matched),
          currentBalance,
          ytdContribution,
          defaultReturnPct: accCfg.defaultReturnPct,
          annualContribution,
          monthlyContribution: annualContribution / 12.0,
          contributionSource,
        };
      });

      const yearlyRemaining =
        group.yearlyMaxContribution !== null ? Math.max(group.yearlyMaxContribution - ytdTotal, 0) : null;
      const yearlyProgressPct =
        group.yearlyMaxContribution !== null && group.yearlyMaxContribution > 0
          ? Math.min(ytdTotal / group.yearlyMaxContribution, 1.0)
          : null;

      const totalRoomRemaining =
        group.totalRoomAvailable !== null ? Math.max(group.totalRoomAvailable - ytdTotal, 0) : null;
      const totalRoomProgressPct =
        group.totalRoomAvailable !== null && group.totalRoomAvailable > 0
          ? Math.min(ytdTotal / group.totalRoomAvailable, 1.0)
          : null;

      const velocityChart = buildVelocityChart(
        accounts.map(a => a.accountName),
        dailyByAccount
      );

      const projection = buildGroupProjection(
        accounts,
        group.halfwayProjectionYear,
        group.fullProjectionYear,
        undefined,
        currentYear
      );

      return {
        groupName: group.groupName,
        halfwayProjectionYear: group.halfwayProjectionYear,
        fullProjectionYear: group.fullProjectionYear,
        yearlyMaxContribution: group.yearlyMaxContribution,
        totalRoomAvailable: group.totalRoomAvailable,
        ytdTotal,
        yearlyRemaining,
        yearlyProgressPct,
        totalRoomRemaining,
        totalRoomProgressPct,
        accounts,
        velocityChart,
        projection,
      };
    });

    return {
      hasInvestments: true,
      groups: groupsPayload,
    };
  }
}
