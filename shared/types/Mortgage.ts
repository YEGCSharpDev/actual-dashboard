/**
 * @file shared/types/Mortgage.ts
 * @description Shared types for the Canadian Mortgage Payoff Calculator vertical slice.
 */

export interface MortgageTermConfig {
  ratePct: number;
  extraMonthly: number;
  monthlyPaymentOverride: number | null;
}

export interface MortgageTermOverride {
  ratePct?: number;
  extraMonthly?: number;
}

export interface MortgageConfig {
  accountName: string;
  openDate: string; // YYYY-MM-DD
  originalPrincipal: number;
  purchasePrice: number | null;
  amortizationYears: number;
  termYears: number;
  prepaymentPrivilegePct: number;
  terms: MortgageTermConfig[];
  defaultRenewalRatePct: number;
}

export type PrepaymentStatus = 'on-track' | 'below-target' | 'above-limit';

export interface MortgageTermSummary {
  termNumber: number;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  ratePct: number;
  minPayment: number;
  extraMonthly: number;
  totalPayment: number;
  startingBalance: number;
  endingBalance: number;
  principalPaid: number;
  interestPaid: number;
  monthsPaid: number;
  paidOffInTerm: boolean;
  isCurrent: boolean;
  isProjected: boolean;
}

export interface MortgageYearlyBreakdown {
  year: number;
  baselineBalance: number;
  acceleratedBalance: number;
  principalPaid: number;
  interestPaid: number;
}

export interface MortgageSimulationResult {
  currentBalance: number;
  currentTermNumber: number;
  currentTermRatePct: number;
  currentMinPayment: number;
  currentExtraMonthly: number;
  currentTotalPayment: number;
  currentMonthlyPrincipal: number;
  currentMonthlyInterest: number;

  prepaymentPrivilegePct: number;
  actualPrepaymentPct: number;
  maxAllowedExtraMonthly: number;
  isOnTrackForPrepayment: boolean;
  prepaymentStatus: PrepaymentStatus;

  nextRenewalDate: string | null;
  monthsUntilRenewal: number;
  remainingAmortizationMonthsAtRenewal: number;
  projectedBalanceAtRenewal: number;
  renewalRatePct: number;
  renewalMinPayment: number;
  renewalTopUpPct: number;
  renewalExtraMonthly: number;
  renewalTotalPayment: number;

  baselinePayoffDate: string;
  acceleratedPayoffDate: string;
  monthsSaved: number;
  baselineTotalInterest: number;
  acceleratedTotalInterest: number;
  totalInterestSaved: number;
  principalPaidSoFar: number;

  yearlyBreakdown: MortgageYearlyBreakdown[];
  termSummaries: MortgageTermSummary[];
}

export interface MortgagePayload {
  hasMortgage: boolean;
  config: MortgageConfig | null;
  accountFound: boolean;
  currentBalance: number;
  asOfDate: string;
  simulation: MortgageSimulationResult | null;
}
