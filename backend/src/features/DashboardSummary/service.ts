import { MonthlySpendingService } from '../MonthlySpending/service.js';
import { BudgetEnvelopeService } from '../BudgetEnvelope/service.js';
import type { IDbClient } from '../../infrastructure/db/IDbClient.js';
import { defaultDbClient } from '../../db/client.js';

import { investmentConfig } from '../../../../shared/config/env.js';

export class DashboardSummaryService {
  constructor(private db: IDbClient = defaultDbClient) {}

  public async getDashboard(month: string) {
    const monthlySpendingService = new MonthlySpendingService(this.db);
    const budgetEnvelopeService = new BudgetEnvelopeService(this.db);

    const [monthlySpending, budgets] = await Promise.all([
      monthlySpendingService.getMonthlySpending(month),
      budgetEnvelopeService.getBudgets(month),
    ]);

    const config = {
      categories: {
        budget_tracking: investmentConfig.budgetTracking,
      },
      hasInvestments: investmentConfig.hasInvestments,
      hasMortgage: investmentConfig.hasMortgage,
    };

    return {
      transactions: monthlySpending.transactions,
      budgets,
      config,
      error: null
    };
  }
}
