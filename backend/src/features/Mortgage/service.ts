/**
 * @file backend/src/features/Mortgage/service.ts
 * @description Service combining env-driven Canadian mortgage terms with the live
 * "Mortgage" account balance from Actual Budget.
 */

import type { IDbClient } from '../../infrastructure/db/IDbClient.js';
import { defaultDbClient } from '../../db/client.js';
import type { MortgageConfig, MortgagePayload } from '@shared/types/Mortgage';
import { mortgageConfig } from '../../../../shared/config/env.js';
import { simulateCanadianMortgage } from '../../../../shared/features/Mortgage/index.js';

interface AccountBalanceRow {
  id: string;
  name: string;
  balance_current: number;
}

export class MortgageService {
  constructor(
    private db: IDbClient = defaultDbClient,
    private config: MortgageConfig | null = mortgageConfig,
    private now: () => Date = () => new Date()
  ) {}

  public async getMortgageData(): Promise<MortgagePayload> {
    const referenceNow = this.now();
    const asOfDate = `${referenceNow.getFullYear()}-${String(referenceNow.getMonth() + 1).padStart(2, '0')}-${String(referenceNow.getDate()).padStart(2, '0')}`;

    if (!this.config) {
      return {
        hasMortgage: false,
        config: null,
        accountFound: false,
        currentBalance: 0,
        asOfDate,
        simulation: null,
      };
    }

    const rawAccounts = await this.db.query<AccountBalanceRow>(`
      SELECT
        a.id,
        a.name,
        COALESCE(SUM(t.amount), 0) as balance_current
      FROM accounts a
      LEFT JOIN v_transactions t ON a.id = t.account AND t.tombstone = 0 AND t.is_parent = 0
      WHERE a.tombstone = 0 AND a.closed = 0
      GROUP BY a.id, a.name
    `);

    const targetName = this.config.accountName.trim().toLowerCase();
    const matched = rawAccounts.find(a => a.name.trim().toLowerCase() === targetName);
    const accountFound = Boolean(matched);
    // In Actual, liability/mortgage accounts store owed principal as a negative number
    const liveBalance = matched ? Math.abs(matched.balance_current) / 100.0 : null;

    const simulation = simulateCanadianMortgage(this.config, liveBalance, { now: referenceNow });

    return {
      hasMortgage: true,
      config: this.config,
      accountFound,
      currentBalance: simulation.currentBalance,
      asOfDate,
      simulation,
    };
  }
}
