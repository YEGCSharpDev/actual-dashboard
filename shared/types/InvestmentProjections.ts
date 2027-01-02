/**
 * @file shared/types/InvestmentProjections.ts
 * @description Shared types for env-driven investment groups, contribution tracking, and projections.
 */

export type ContributionSource = 'schedule' | 'config' | 'none';

export interface InvestmentAccountConfig {
  accountName: string;
  defaultReturnPct: number;
  monthlyContributionOverride: number | null;
  annualContributionOverride: number | null;
}

export interface InvestmentGroupConfig {
  groupName: string;
  halfwayProjectionYear: number;
  fullProjectionYear: number;
  yearlyMaxContribution: number | null;
  totalRoomAvailable: number | null;
  accounts: InvestmentAccountConfig[];
}

export interface InvestmentAccountSnapshot {
  accountName: string;
  found: boolean;
  currentBalance: number;
  ytdContribution: number;
  defaultReturnPct: number;
  annualContribution: number;
  monthlyContribution: number;
  contributionSource: ContributionSource;
}

export interface VelocityChartDataset {
  label: string;
  data: number[];
  borderColor: string;
  backgroundColor: string;
  fill: boolean;
  tension: number;
  borderWidth: number;
  pointRadius: number;
}

export interface VelocityChartData {
  labels: string[];
  datasets: VelocityChartDataset[];
}

export interface ProjectionSeries {
  years: number[];
  forecastData: Record<string, number[]>;
  totalCurrent: number;
  totalHalfway: number;
  totalFinal: number;
}

export interface InvestmentGroupPayload {
  groupName: string;
  halfwayProjectionYear: number;
  fullProjectionYear: number;
  yearlyMaxContribution: number | null;
  totalRoomAvailable: number | null;
  ytdTotal: number;
  yearlyRemaining: number | null;
  yearlyProgressPct: number | null;
  totalRoomRemaining: number | null;
  totalRoomProgressPct: number | null;
  accounts: InvestmentAccountSnapshot[];
  velocityChart: VelocityChartData | null;
  projection: ProjectionSeries;
}

export interface InvestmentProjectionsPayload {
  hasInvestments: boolean;
  groups: InvestmentGroupPayload[];
}
