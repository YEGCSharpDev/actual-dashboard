import type {
  InvestmentAccountConfig,
  InvestmentGroupConfig,
  ProjectionSeries,
} from '../../types/InvestmentProjections.js';

const DEFAULT_RETURN_PCT = 7.0;
const DEFAULT_FULL_PROJECTION_YEARS = 30;

const RECONCILIATION_MARKERS = [
  'reconciliation balance adjustment',
  'starting balance',
  'entered automatically by ynab',
];

function parseOptionalNonNegativeNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

function parsePositiveInt(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num) || num < 1) return fallback;
  return Math.floor(num);
}

function parseAccountEntry(raw: unknown): InvestmentAccountConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const accountName = typeof obj.account_name === 'string' ? obj.account_name.trim() : '';
  if (!accountName) return null;

  const returnRaw = parseOptionalNonNegativeNumber(obj.default_return_pct);
  const defaultReturnPct = returnRaw !== null ? returnRaw : DEFAULT_RETURN_PCT;
  const monthlyContributionOverride = parseOptionalNonNegativeNumber(obj.monthly_contribution);
  const explicitAnnual = parseOptionalNonNegativeNumber(obj.annual_contribution);
  const annualContributionOverride =
    explicitAnnual !== null
      ? explicitAnnual
      : monthlyContributionOverride !== null
        ? monthlyContributionOverride * 12
        : null;

  return {
    accountName,
    defaultReturnPct,
    monthlyContributionOverride,
    annualContributionOverride,
  };
}

function parseGroupEntry(raw: unknown): InvestmentGroupConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const fullProjectionYear = parsePositiveInt(obj.full_projection_year, DEFAULT_FULL_PROJECTION_YEARS);
  const defaultHalfway = Math.max(1, Math.floor(fullProjectionYear / 2));
  const rawHalfway = parsePositiveInt(obj.halfway_projection_year, defaultHalfway);
  const halfwayProjectionYear = Math.min(rawHalfway, fullProjectionYear);

  const yearlyMaxContribution = parseOptionalNonNegativeNumber(obj.yearly_max_contribution);
  const totalRoomAvailable = parseOptionalNonNegativeNumber(obj.total_room_available);

  // Grouped format: { group: "...", accounts: [{ account_name: "..." }, ...] }
  if (Array.isArray(obj.accounts)) {
    const groupName = typeof obj.group === 'string' ? obj.group.trim() : '';
    if (!groupName) return null;
    const accounts: InvestmentAccountConfig[] = [];
    for (const accRaw of obj.accounts) {
      const parsed = parseAccountEntry(accRaw);
      if (parsed) {
        accounts.push(parsed);
      } else {
        console.error('Skipping invalid account entry in ACTUAL_INVESTMENT_ACCOUNTS:', accRaw);
      }
    }
    if (accounts.length === 0) return null;
    return {
      groupName,
      halfwayProjectionYear,
      fullProjectionYear,
      yearlyMaxContribution,
      totalRoomAvailable,
      accounts,
    };
  }

  // Flat single-account shorthand: { account_name: "...", group?: "...", ... }
  const account = parseAccountEntry(obj);
  if (!account) return null;
  const groupName = typeof obj.group === 'string' && obj.group.trim().length > 0
    ? obj.group.trim()
    : account.accountName;

  return {
    groupName,
    halfwayProjectionYear,
    fullProjectionYear,
    yearlyMaxContribution,
    totalRoomAvailable,
    accounts: [account],
  };
}

/**
 * Parses ACTUAL_INVESTMENT_ACCOUNTS env var JSON into validated InvestmentGroupConfig objects.
 * Supports both multi-account groups and flat single-account shorthand.
 */
export function parseInvestmentAccounts(raw: string | undefined): InvestmentGroupConfig[] {
  if (!raw || !raw.trim()) return [];
  const trimmed = raw.trim();
  const unwrapped =
    (trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))
      ? trimmed.slice(1, -1)
      : trimmed;

  let parsed: unknown;
  try {
    parsed = JSON.parse(unwrapped);
  } catch (err) {
    console.error(`Failed to parse ACTUAL_INVESTMENT_ACCOUNTS JSON: "${raw}"`, err);
    return [];
  }

  const candidates = Array.isArray(parsed) ? parsed : [parsed];
  const groups: InvestmentGroupConfig[] = [];

  for (const candidate of candidates) {
    const group = parseGroupEntry(candidate);
    if (group) {
      groups.push(group);
    } else {
      console.error('Skipping invalid entry in ACTUAL_INVESTMENT_ACCOUNTS:', candidate);
    }
  }

  return groups;
}

/**
 * Returns true if a transaction represents a starting balance or reconciliation adjustment
 * (including YNAB-imported adjustments) rather than a real contribution.
 */
export function isReconciliationTransaction(tx: {
  starting_balance_flag?: number | null;
  notes?: string | null;
  payee_name?: string | null;
}): boolean {
  if (tx.starting_balance_flag) return true;
  const notes = (tx.notes ?? '').toLowerCase();
  const payee = (tx.payee_name ?? '').toLowerCase();
  return RECONCILIATION_MARKERS.some(marker => notes.includes(marker) || payee.includes(marker));
}

interface ScheduleLike {
  account_id: string | null;
  payee_transfer_acct: string | null;
  raw_amount: number | string | null;
  raw_date: string | null;
}

interface RecurPattern {
  value: number;
  type: 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'day';
}

interface RecurRule {
  frequency?: unknown;
  interval?: unknown;
  patterns?: unknown;
  start?: unknown;
  endMode?: unknown;
  endDate?: unknown;
  endOccurrences?: unknown;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
};

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toDayNum(date: CalendarDate): number {
  return Math.floor(Date.UTC(date.year, date.month - 1, date.day) / MS_PER_DAY);
}

function parseIsoDate(raw: unknown): CalendarDate | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function parseValidPatterns(raw: unknown): RecurPattern[] {
  if (!Array.isArray(raw)) return [];
  const patterns: RecurPattern[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const p = item as Record<string, unknown>;
    const value = Number(p.value);
    const type = p.type;
    if (
      Number.isInteger(value) &&
      typeof type === 'string' &&
      (type === 'day' || type in WEEKDAY_MAP)
    ) {
      patterns.push({ value, type: type as RecurPattern['type'] });
    }
  }
  return patterns;
}

function resolveMonthlyDay(year: number, month: number, value: number): number {
  const maxDay = daysInMonth(year, month);
  if (value < 0) {
    return Math.max(1, maxDay + value + 1);
  }
  return Math.min(Math.max(1, value), maxDay);
}

function countOccurrencesInRange(
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly',
  interval: number,
  patterns: RecurPattern[],
  start: CalendarDate,
  yearStartDayNum: number,
  effectiveEndDayNum: number,
  maxTotalOccurrences: number | null
): number {
  const startDayNum = toDayNum(start);
  let emitted = 0;
  let inYear = 0;

  const record = (dayNum: number): boolean => {
    if (dayNum < startDayNum) return false;
    if (dayNum > effectiveEndDayNum) return true;
    emitted += 1;
    if (dayNum >= yearStartDayNum) {
      inYear += 1;
    }
    if (maxTotalOccurrences !== null && emitted >= maxTotalOccurrences) {
      return true;
    }
    return false;
  };

  if (frequency === 'daily') {
    for (let dn = startDayNum; dn <= effectiveEndDayNum; dn += interval) {
      if (record(dn)) break;
    }
    return inYear;
  }

  if (frequency === 'weekly') {
    const weekdayTargets = patterns
      .filter(p => p.type in WEEKDAY_MAP)
      .map(p => WEEKDAY_MAP[p.type])
      .sort((a, b) => a - b);
    const uniqueWeekdays = Array.from(new Set(weekdayTargets));

    if (uniqueWeekdays.length === 0) {
      for (let dn = startDayNum; dn <= effectiveEndDayNum; dn += 7 * interval) {
        if (record(dn)) break;
      }
      return inYear;
    }

    const startDow = new Date(startDayNum * MS_PER_DAY).getUTCDay();
    const weekStart = startDayNum - startDow;
    let done = false;
    for (let ws = weekStart; ws <= effectiveEndDayNum && !done; ws += 7 * interval) {
      for (const dow of uniqueWeekdays) {
        if (record(ws + dow)) {
          done = true;
          break;
        }
      }
    }
    return inYear;
  }

  if (frequency === 'monthly') {
    const dayPatterns = patterns
      .filter(p => p.type === 'day')
      .map(p => p.value);
    let year = start.year;
    let month = start.month;
    let done = false;

    while (!done) {
      const monthFirstDayNum = toDayNum({ year, month, day: 1 });
      if (monthFirstDayNum > effectiveEndDayNum) break;

      const days =
        dayPatterns.length > 0
          ? Array.from(new Set(dayPatterns.map(v => resolveMonthlyDay(year, month, v)))).sort((a, b) => a - b)
          : [Math.min(start.day, daysInMonth(year, month))];

      for (const day of days) {
        if (record(toDayNum({ year, month, day }))) {
          done = true;
          break;
        }
      }

      const totalMonths = year * 12 + (month - 1) + interval;
      year = Math.floor(totalMonths / 12);
      month = (totalMonths % 12) + 1;
    }
    return inYear;
  }

  // frequency === 'yearly'
  for (let year = start.year; ; year += interval) {
    const day = Math.min(start.day, daysInMonth(year, start.month));
    const dn = toDayNum({ year, month: start.month, day });
    if (record(dn)) break;
  }
  return inYear;
}

function parseAmountCents(raw: number | string | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === 'number' && Number.isFinite(parsed)) {
      return parsed;
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const range = parsed as Record<string, unknown>;
      const num1 = Number(range.num1);
      const num2 = Number(range.num2);
      if (Number.isFinite(num1) && Number.isFinite(num2)) {
        return (num1 + num2) / 2;
      }
    }
  } catch {
    const num = Number(trimmed);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function parseRecurRule(raw: string | null): RecurRule | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as RecurRule;
    }
  } catch {
    // Plain date string (e.g. "2027-01-15") represents a one-off schedule — not recurring
  }
  return null;
}

/**
 * Computes the current-year dollar contribution from an Actual Budget schedule targeting `targetAccountId`.
 * - For perpetual schedules starting on or before Jan 1 of the current year, annualizes by frequency.
 * - For bounded schedules (endMode: 'on_date' / 'after_n_occurrences') or mid-year starts, counts exact
 *   occurrences falling inside the current calendar year.
 * Returns 0 if the schedule is not a recurring contribution into `targetAccountId` or has already ended.
 */
export function annualizeScheduleAmount(
  schedule: ScheduleLike,
  targetAccountId: string,
  now: Date = new Date()
): number {
  const amountCents = parseAmountCents(schedule.raw_amount);
  if (amountCents === null || amountCents === 0) return 0;

  let inflowCents: number;
  if (schedule.payee_transfer_acct === targetAccountId && amountCents < 0) {
    // Transfer from an on-budget account into the investment account
    inflowCents = Math.abs(amountCents);
  } else if (schedule.account_id === targetAccountId && amountCents > 0) {
    // Direct deposit/inflow schedule recorded on the investment account
    inflowCents = amountCents;
  } else {
    return 0;
  }

  const rule = parseRecurRule(schedule.raw_date);
  if (!rule || typeof rule.frequency !== 'string') return 0;

  const freq = rule.frequency;
  if (freq !== 'daily' && freq !== 'weekly' && freq !== 'monthly' && freq !== 'yearly') {
    return 0;
  }

  const intervalRaw = Number(rule.interval);
  const interval = Number.isFinite(intervalRaw) && intervalRaw >= 1 ? Math.floor(intervalRaw) : 1;
  const patterns = parseValidPatterns(rule.patterns);
  const patternsCount = patterns.length > 0 ? patterns.length : 1;

  const currentYear = now.getFullYear();
  const yearStartDayNum = toDayNum({ year: currentYear, month: 1, day: 1 });
  const yearEndDayNum = toDayNum({ year: currentYear, month: 12, day: 31 });

  const start = parseIsoDate(rule.start);
  const startDayNum = start ? toDayNum(start) : null;
  const endMode = typeof rule.endMode === 'string' ? rule.endMode : 'never';
  const isPerpetual = endMode === 'never' || endMode === '';

  if (isPerpetual && (startDayNum === null || startDayNum <= yearStartDayNum)) {
    let occurrencesPerYear: number;
    switch (freq) {
      case 'daily':
        occurrencesPerYear = (365 / interval) * patternsCount;
        break;
      case 'weekly':
        occurrencesPerYear = (52 / interval) * patternsCount;
        break;
      case 'monthly':
        occurrencesPerYear = (12 / interval) * patternsCount;
        break;
      case 'yearly':
        occurrencesPerYear = (1 / interval) * patternsCount;
        break;
    }
    return (inflowCents / 100.0) * occurrencesPerYear;
  }

  if (!start || startDayNum === null || startDayNum > yearEndDayNum) {
    return 0;
  }

  let effectiveEndDayNum = yearEndDayNum;
  let maxTotalOccurrences: number | null = null;

  if (endMode === 'on_date') {
    const endDate = parseIsoDate(rule.endDate);
    if (!endDate) return 0;
    const endDayNum = toDayNum(endDate);
    if (endDayNum < yearStartDayNum) return 0;
    effectiveEndDayNum = Math.min(yearEndDayNum, endDayNum);
  } else if (endMode === 'after_n_occurrences') {
    const count = Number(rule.endOccurrences);
    if (!Number.isFinite(count) || count < 1) return 0;
    maxTotalOccurrences = Math.floor(count);
  }

  const occurrences = countOccurrencesInRange(
    freq,
    interval,
    patterns,
    start,
    yearStartDayNum,
    effectiveEndDayNum,
    maxTotalOccurrences
  );

  return (inflowCents / 100.0) * occurrences;
}

export interface ProjectionAccountInput {
  accountName: string;
  currentBalance: number;
  annualContribution: number;
  defaultReturnPct: number;
}

/**
 * Computes annual compound growth projection series for all accounts in a group.
 * Balance_t = Balance_{t-1} * (1 + r) + annualContribution
 */
export function buildGroupProjection(
  accounts: ProjectionAccountInput[],
  halfwayProjectionYear: number,
  fullProjectionYear: number,
  returnPctOverrides?: Record<string, number>,
  currentYear: number = new Date().getFullYear()
): ProjectionSeries {
  const safeFull = Math.max(1, Math.floor(fullProjectionYear));
  const safeHalfway = Math.min(Math.max(1, Math.floor(halfwayProjectionYear)), safeFull);

  const years: number[] = [];
  for (let offset = 0; offset <= safeFull; offset += 1) {
    years.push(currentYear + offset);
  }

  const forecastData: Record<string, number[]> = {};
  let totalCurrent = 0;
  let totalHalfway = 0;
  let totalFinal = 0;

  for (const acc of accounts) {
    const returnPct = returnPctOverrides?.[acc.accountName] ?? acc.defaultReturnPct;
    const rate = returnPct / 100.0;
    const series: number[] = [];
    let balance = acc.currentBalance;
    totalCurrent += balance;

    for (let offset = 0; offset <= safeFull; offset += 1) {
      if (offset === safeHalfway) totalHalfway += balance;
      if (offset === safeFull) totalFinal += balance;
      series.push(balance);
      balance = balance * (1 + rate) + acc.annualContribution;
    }

    forecastData[acc.accountName] = series;
  }

  return {
    years,
    forecastData,
    totalCurrent,
    totalHalfway,
    totalFinal,
  };
}
