import type { StandardProjectionConfig, TFSAProjectionConfig } from '../types/InvestmentProjections.js';
import { parsePaydaySchedules } from '../features/Paydays/index.js';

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

const respConfig: StandardProjectionConfig = {
  identifier: cleanEnvString(process.env.ACTUAL_RESP_IDENTIFIER, 'RESP'),
  horizonYears: Number(process.env.ACTUAL_RESP_HORIZON_YEARS || 10),
  defaultReturnPct: Number(process.env.ACTUAL_RESP_DEFAULT_RETURN_PCT || 4.0),
  annualContribution: Number(process.env.ACTUAL_RESP_MONTHLY_CONTRIBUTION || 0.0) * 12,
};

const rrspConfig: StandardProjectionConfig = {
  identifier: cleanEnvString(process.env.ACTUAL_RRSP_IDENTIFIER, 'RRSP'),
  horizonYears: Number(process.env.ACTUAL_RRSP_HORIZON_YEARS || 30),
  defaultReturnPct: Number(process.env.ACTUAL_RRSP_DEFAULT_RETURN_PCT || 8.0),
  annualContribution: Number(process.env.ACTUAL_RRSP_ANNUAL_CONTRIBUTION || 0.0),
};

const tfsaConfig: TFSAProjectionConfig = {
  horizonYears: Number(process.env.ACTUAL_TFSA_HORIZON_YEARS || 30),
  totalRoom: Number(process.env.ACTUAL_TFSA_TOTAL_ROOM || process.env.ACTUAL_TFSA_ANNUAL_ROOM || 7000.0),
  base: {
    identifier: cleanEnvString(process.env.ACTUAL_TFSA_BASE_IDENTIFIER, ''),
    defaultReturnPct: Number(process.env.ACTUAL_TFSA_BASE_DEFAULT_RETURN_PCT || 4.0),
    monthlyContribution: Number(process.env.ACTUAL_TFSA_BASE_MONTHLY_CONTRIBUTION || 0.0),
  },
  catchup: {
    identifier: cleanEnvString(process.env.ACTUAL_TFSA_CATCHUP_IDENTIFIER, ''),
    defaultReturnPct: Number(process.env.ACTUAL_TFSA_CATCHUP_DEFAULT_RETURN_PCT || 8.0),
    catchupYearContribution: Number(process.env.ACTUAL_TFSA_CATCHUP_YEAR_CONTRIBUTION || 0.0),
  }
};

const tfsaYtdLimit = Number(process.env.ACTUAL_TFSA_YTD_LIMIT || 7000.0);
const tfsaTracking = parseJsonEnvArray(process.env.ACTUAL_TFSA_TRACKING);
const budgetTracking = parseJsonEnvArray(process.env.ACTUAL_BUDGET_TRACKING);

const hasRESP = !!process.env.ACTUAL_RESP_IDENTIFIER;
const hasRRSP = !!process.env.ACTUAL_RRSP_IDENTIFIER;
const hasTFSA = tfsaTracking.length > 0;

const hasInvestments = hasRESP || hasRRSP || hasTFSA;

export const investmentConfig = {
  resp: respConfig,
  rrsp: rrspConfig,
  tfsa: tfsaConfig,
  tfsaYtdLimit,
  tfsaTracking,
  budgetTracking,
  hasRESP,
  hasRRSP,
  hasTFSA,
  hasInvestments
} as const;
