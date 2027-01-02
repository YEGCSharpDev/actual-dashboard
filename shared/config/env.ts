import { parsePaydaySchedules } from '../features/Paydays/index.js';
import { parseInvestmentAccounts } from '../features/InvestmentAccounts/index.js';
import { parseMortgageConfig } from '../features/Mortgage/index.js';

export const cleanEnvString = (val: string | undefined, defaultVal: string = ''): string => {
  if (!val) return defaultVal;
  return val.trim().replace(/^['"]|['"]$/g, '');
};

export const parseJsonEnvArray = (val: string | undefined): string[] => {
  if (!val) return [];
  const clean = val.trim().replace(/^['"]|['"]$/g, '');
  try {
    return JSON.parse(clean);
  } catch (err) {
    console.error(`Failed to parse JSON env array: "${val}"`, err);
    return [];
  }
};

export const parseSyncIntervalMinutes = (val: string | undefined, defaultMinutes: number = 60): number => {
  if (!val) return defaultMinutes;
  const parsed = Number(val.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return defaultMinutes;
  return Math.max(1, parsed);
};

const CANADIAN_PROVINCES = new Set([
  'AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT',
]);

export const parseCanadianProvince = (val: string | undefined): string | null => {
  const clean = cleanEnvString(val).toUpperCase();
  if (!clean) return null;
  if (!CANADIAN_PROVINCES.has(clean)) {
    console.warn(`Invalid ACTUAL_HOLIDAY_PROVINCE "${val}". Expected one of: ${Array.from(CANADIAN_PROVINCES).join(', ')}. Ignoring.`);
    return null;
  }
  return clean;
};

export const syncIntervalMinutes = parseSyncIntervalMinutes(process.env.ACTUAL_SYNC_INTERVAL_MINUTES, 60);
export const paydaySchedules = parsePaydaySchedules(process.env.ACTUAL_PAYDAYS);
export const holidayProvince = parseCanadianProvince(process.env.ACTUAL_HOLIDAY_PROVINCE);
export const holidayIncludeOptional = cleanEnvString(process.env.ACTUAL_HOLIDAY_INCLUDE_OPTIONAL).toLowerCase() === 'true';

const investmentAccountGroups = parseInvestmentAccounts(process.env.ACTUAL_INVESTMENT_ACCOUNTS);
const budgetTracking = parseJsonEnvArray(process.env.ACTUAL_BUDGET_TRACKING);

export const mortgageConfig = parseMortgageConfig(process.env.ACTUAL_MORTGAGE);

export const investmentConfig = {
  groups: investmentAccountGroups,
  budgetTracking,
  hasInvestments: investmentAccountGroups.length > 0,
  hasMortgage: mortgageConfig !== null,
} as const;
