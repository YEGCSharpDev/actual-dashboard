/**
 * @file shared/features/Mortgage/index.ts
 * @description Canadian mortgage math engine using semi-annual compounding (Interest Act §6),
 * multi-term 5-year renewal simulation, prepayment privilege tracking, and live Actual balance anchoring.
 */

import type {
  MortgageConfig,
  MortgageSimulationResult,
  MortgageTermConfig,
  MortgageTermSummary,
  MortgageYearlyBreakdown,
  PrepaymentStatus,
} from '../../types/Mortgage.js';

const DEFAULT_ACCOUNT_NAME = 'Mortgage';
const DEFAULT_AMORTIZATION_YEARS = 25;
const DEFAULT_TERM_YEARS = 5;
const DEFAULT_PREPAYMENT_PRIVILEGE_PCT = 20;
const MAX_SIMULATION_MONTHS = 600;
const PAYOFF_EPSILON = 0.005;

interface YearMonth {
  year: number;
  month: number; // 1-12
}

function addMonths(ym: YearMonth, delta: number): YearMonth {
  const total = ym.year * 12 + (ym.month - 1) + delta;
  return {
    year: Math.floor(total / 12),
    month: (total % 12) + 1,
  };
}

function diffMonths(from: YearMonth, to: YearMonth): number {
  return (to.year - from.year) * 12 + (to.month - from.month);
}

function formatYearMonthDate(ym: YearMonth, day: number = 1): string {
  const maxDay = new Date(Date.UTC(ym.year, ym.month, 0)).getUTCDate();
  const safeDay = Math.min(Math.max(1, day), maxDay);
  return `${ym.year}-${String(ym.month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

function parseIsoDate(raw: unknown): { year: number; month: number; day: number } | null {
  if (typeof raw !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > maxDay) return null;
  return { year, month, day };
}

function parseOptionalPositive(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

function parseOptionalNonNegative(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const num = Number(val);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Converts a nominal annual Canadian fixed mortgage rate (compounded semi-annually)
 * into the equivalent effective monthly interest rate: (1 + r/2)^(2/12) - 1.
 */
export function getCanadianMonthlyRate(annualRatePct: number): number {
  if (!Number.isFinite(annualRatePct) || annualRatePct <= 0) return 0;
  const nominal = annualRatePct / 100.0;
  return Math.pow(1 + nominal / 2, 2 / 12) - 1;
}

/**
 * Calculates the contractual monthly P+I payment using Canadian semi-annual compounding.
 */
export function calculateCanadianMonthlyPayment(
  principal: number,
  annualRatePct: number,
  months: number
): number {
  if (principal <= 0 || months <= 0) return 0;
  const n = Math.max(1, Math.round(months));
  const i = getCanadianMonthlyRate(annualRatePct);
  if (i === 0) return principal / n;
  const factor = Math.pow(1 + i, n);
  return (principal * (i * factor)) / (factor - 1);
}

/**
 * Parses ACTUAL_MORTGAGE env var JSON into a validated MortgageConfig object.
 * Returns null if unset, empty, or invalid.
 */
export function parseMortgageConfig(raw: string | undefined): MortgageConfig | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const unwrapped =
    (trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith('"') && trimmed.endsWith('"'))
      ? trimmed.slice(1, -1)
      : trimmed;

  let parsed: unknown;
  try {
    parsed = JSON.parse(unwrapped);
  } catch (err) {
    console.error(`Failed to parse ACTUAL_MORTGAGE JSON: "${raw}"`, err);
    return null;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    console.error('Invalid ACTUAL_MORTGAGE: expected a JSON object.');
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  const openDateParsed = parseIsoDate(obj.open_date);
  const originalPrincipal = parseOptionalPositive(obj.original_principal);
  if (!openDateParsed || originalPrincipal === null || !Array.isArray(obj.terms) || obj.terms.length === 0) {
    console.error('Invalid ACTUAL_MORTGAGE: open_date, original_principal, and non-empty terms[] are required.');
    return null;
  }

  const terms: MortgageTermConfig[] = [];
  for (const rawTerm of obj.terms) {
    if (!rawTerm || typeof rawTerm !== 'object' || Array.isArray(rawTerm)) return null;
    const t = rawTerm as Record<string, unknown>;
    const ratePct = parseOptionalNonNegative(t.rate_pct);
    if (ratePct === null) {
      console.error('Invalid ACTUAL_MORTGAGE term: rate_pct must be a non-negative number.');
      return null;
    }
    const extraMonthly = parseOptionalNonNegative(t.extra_monthly) ?? 0;
    const monthlyPaymentOverride = parseOptionalPositive(t.monthly_payment);
    terms.push({ ratePct, extraMonthly, monthlyPaymentOverride });
  }

  const accountName =
    typeof obj.account_name === 'string' && obj.account_name.trim().length > 0
      ? obj.account_name.trim()
      : DEFAULT_ACCOUNT_NAME;
  const amortizationYears = Math.max(1, Math.floor(parseOptionalPositive(obj.amortization_years) ?? DEFAULT_AMORTIZATION_YEARS));
  const termYears = Math.max(1, Math.floor(parseOptionalPositive(obj.term_years) ?? DEFAULT_TERM_YEARS));
  const prepaymentPrivilegePct = parseOptionalNonNegative(obj.prepayment_privilege_pct) ?? DEFAULT_PREPAYMENT_PRIVILEGE_PCT;
  const defaultRenewalRatePct = parseOptionalNonNegative(obj.default_renewal_rate_pct) ?? terms[terms.length - 1].ratePct;
  const purchasePrice = parseOptionalPositive(obj.purchase_price);

  return {
    accountName,
    openDate: `${openDateParsed.year}-${String(openDateParsed.month).padStart(2, '0')}-${String(openDateParsed.day).padStart(2, '0')}`,
    originalPrincipal,
    purchasePrice,
    amortizationYears,
    termYears,
    prepaymentPrivilegePct,
    terms,
    defaultRenewalRatePct,
  };
}

export interface MortgageSimulationOptions {
  renewalRatePct?: number;
  renewalTopUpPct?: number;
  now?: Date;
}

/**
 * Simulates both the contractual minimum-only baseline and the actual/accelerated Canadian mortgage path,
 * anchoring the accelerated path to the live Actual Budget balance at `now` when provided.
 */
export function simulateCanadianMortgage(
  config: MortgageConfig,
  liveBalance: number | null,
  options: MortgageSimulationOptions = {}
): MortgageSimulationResult {
  const now = options.now ?? new Date();
  const renewalRatePct =
    options.renewalRatePct !== undefined && Number.isFinite(options.renewalRatePct) && options.renewalRatePct >= 0
      ? options.renewalRatePct
      : config.defaultRenewalRatePct;
  const renewalTopUpPct =
    options.renewalTopUpPct !== undefined && Number.isFinite(options.renewalTopUpPct) && options.renewalTopUpPct >= 0
      ? options.renewalTopUpPct
      : config.prepaymentPrivilegePct;

  const openParsed = parseIsoDate(config.openDate) ?? { year: now.getFullYear(), month: 1, day: 1 };
  const openYM: YearMonth = { year: openParsed.year, month: openParsed.month };
  const nowYM: YearMonth = { year: now.getFullYear(), month: now.getMonth() + 1 };
  const elapsedAtNow = Math.max(0, diffMonths(openYM, nowYM));

  const totalAmortizationMonths = config.amortizationYears * 12;
  const termMonths = config.termYears * 12;
  const currentTermIndex = Math.floor(elapsedAtNow / termMonths);

  // --- Path A: Contractual Minimum-Only Baseline ---
  let baseBal = config.originalPrincipal;
  let baseMonthIdx = 0;
  let baseTotalInterest = 0;
  let baseRatePct = config.terms[0]?.ratePct ?? renewalRatePct;
  let baseMonthlyRate = getCanadianMonthlyRate(baseRatePct);
  let basePayment = calculateCanadianMonthlyPayment(baseBal, baseRatePct, totalAmortizationMonths);
  const baseYearEndBal = new Map<number, number>();

  while (baseBal > PAYOFF_EPSILON && baseMonthIdx < MAX_SIMULATION_MONTHS) {
    if (baseMonthIdx > 0 && baseMonthIdx % termMonths === 0) {
      const termIdx = Math.floor(baseMonthIdx / termMonths);
      baseRatePct = config.terms[termIdx]?.ratePct ?? renewalRatePct;
      baseMonthlyRate = getCanadianMonthlyRate(baseRatePct);
      const remainingContractual = Math.max(1, totalAmortizationMonths - baseMonthIdx);
      basePayment = calculateCanadianMonthlyPayment(baseBal, baseRatePct, remainingContractual);
    }

    const interest = baseBal * baseMonthlyRate;
    const principal = Math.min(baseBal, Math.max(0, basePayment - interest));
    baseBal = Math.max(0, baseBal - principal);
    baseTotalInterest += interest;

    const ym = addMonths(openYM, baseMonthIdx);
    baseYearEndBal.set(ym.year, baseBal);
    baseMonthIdx += 1;
  }

  const baselinePayoffDate = formatYearMonthDate(addMonths(openYM, Math.max(0, baseMonthIdx - 1)), openParsed.day);

  // --- Path B: Actual + Accelerated Path ---
  let accBal = config.originalPrincipal;
  let accMonthIdx = 0;
  let accTotalInterest = 0;
  let activeRatePct = config.terms[0]?.ratePct ?? renewalRatePct;
  let activeMonthlyRate = getCanadianMonthlyRate(activeRatePct);
  let activeMinPayment =
    config.terms[0]?.monthlyPaymentOverride ??
    calculateCanadianMonthlyPayment(accBal, activeRatePct, totalAmortizationMonths);
  let activeExtraMonthly = config.terms[0]?.extraMonthly ?? 0;

  let currentMinPayment = activeMinPayment;
  let currentExtraMonthly = activeExtraMonthly;
  let currentTermRatePct = activeRatePct;
  let currentBalanceAtNow = accBal;
  let anchored = false;

  const accYearEndBal = new Map<number, number>();
  const yearPrincipal = new Map<number, number>();
  const yearInterest = new Map<number, number>();
  const termSummaries: MortgageTermSummary[] = [];
  let termAccumulator: MortgageTermSummary | null = null;

  const finalizeTerm = (term: MortgageTermSummary | null, endingBalance: number) => {
    if (!term) return;
    term.endingBalance = Math.max(0, endingBalance);
    termSummaries.push(term);
  };

  while (accMonthIdx < MAX_SIMULATION_MONTHS) {
    // Anchor balance to live Actual balance once we reach `now`
    if (!anchored && accMonthIdx === elapsedAtNow) {
      anchored = true;
      if (liveBalance !== null && Number.isFinite(liveBalance)) {
        accBal = Math.max(0, liveBalance);
      }
      currentBalanceAtNow = accBal;
      currentTermRatePct = activeRatePct;
      currentMinPayment = activeMinPayment;
      currentExtraMonthly = activeExtraMonthly;
    }

    if (accBal <= PAYOFF_EPSILON) {
      break;
    }

    // Check term renewal boundary
    if (accMonthIdx > 0 && accMonthIdx % termMonths === 0) {
      finalizeTerm(termAccumulator, accBal);
      termAccumulator = null;

      const termIdx = Math.floor(accMonthIdx / termMonths);
      const remainingContractual = Math.max(1, totalAmortizationMonths - accMonthIdx);
      const explicitTerm = config.terms[termIdx];

      if (termIdx <= currentTermIndex && explicitTerm) {
        activeRatePct = explicitTerm.ratePct;
        activeMinPayment =
          explicitTerm.monthlyPaymentOverride ??
          calculateCanadianMonthlyPayment(accBal, activeRatePct, remainingContractual);
        activeExtraMonthly = explicitTerm.extraMonthly;
      } else {
        activeRatePct = renewalRatePct;
        activeMinPayment = calculateCanadianMonthlyPayment(accBal, activeRatePct, remainingContractual);
        activeExtraMonthly = activeMinPayment * (renewalTopUpPct / 100.0);
      }
      activeMonthlyRate = getCanadianMonthlyRate(activeRatePct);

      if (accMonthIdx === elapsedAtNow) {
        currentTermRatePct = activeRatePct;
        currentMinPayment = activeMinPayment;
        currentExtraMonthly = activeExtraMonthly;
      }
    }

    // Initialize term summary when entering a new term
    if (!termAccumulator) {
      const termIdx = Math.floor(accMonthIdx / termMonths);
      const startYM = addMonths(openYM, termIdx * termMonths);
      const endYM = addMonths(openYM, (termIdx + 1) * termMonths);
      termAccumulator = {
        termNumber: termIdx + 1,
        startDate: formatYearMonthDate(startYM, openParsed.day),
        endDate: formatYearMonthDate(endYM, openParsed.day),
        ratePct: activeRatePct,
        minPayment: activeMinPayment,
        extraMonthly: activeExtraMonthly,
        totalPayment: activeMinPayment + activeExtraMonthly,
        startingBalance: accBal,
        endingBalance: accBal,
        principalPaid: 0,
        interestPaid: 0,
        isCurrent: termIdx === currentTermIndex,
        isProjected: termIdx > currentTermIndex,
      };
    }

    const interest = accBal * activeMonthlyRate;
    const desiredTotal = activeMinPayment + activeExtraMonthly;
    const paymentApplied = Math.min(accBal + interest, desiredTotal);
    const principal = Math.min(accBal, Math.max(0, paymentApplied - interest));

    accBal = Math.max(0, accBal - principal);
    accTotalInterest += interest;

    termAccumulator.principalPaid += principal;
    termAccumulator.interestPaid += interest;
    termAccumulator.endingBalance = accBal;

    const ym = addMonths(openYM, accMonthIdx);
    accYearEndBal.set(ym.year, accBal);
    yearPrincipal.set(ym.year, (yearPrincipal.get(ym.year) ?? 0) + principal);
    yearInterest.set(ym.year, (yearInterest.get(ym.year) ?? 0) + interest);

    accMonthIdx += 1;
  }

  finalizeTerm(termAccumulator, accBal);

  if (!anchored) {
    currentBalanceAtNow = liveBalance !== null ? Math.max(0, liveBalance) : accBal;
    currentTermRatePct = activeRatePct;
    currentMinPayment = activeMinPayment;
    currentExtraMonthly = activeExtraMonthly;
  }

  const acceleratedPayoffDate =
    accMonthIdx > 0
      ? formatYearMonthDate(addMonths(openYM, accMonthIdx - 1), openParsed.day)
      : formatYearMonthDate(nowYM, openParsed.day);

  // Current monthly P vs I breakdown on the live balance
  const currentMonthlyRate = getCanadianMonthlyRate(currentTermRatePct);
  const currentTotalPayment = currentMinPayment + currentExtraMonthly;
  const currentMonthlyInterest = currentBalanceAtNow * currentMonthlyRate;
  const currentMonthlyPrincipal = Math.min(
    currentBalanceAtNow,
    Math.max(0, currentTotalPayment - currentMonthlyInterest)
  );

  // Prepayment privilege check
  const actualPrepaymentPct =
    currentMinPayment > 0 ? (currentExtraMonthly / currentMinPayment) * 100.0 : 0;
  const maxAllowedExtraMonthly = currentMinPayment * (config.prepaymentPrivilegePct / 100.0);
  let prepaymentStatus: PrepaymentStatus;
  if (actualPrepaymentPct > config.prepaymentPrivilegePct + 0.5) {
    prepaymentStatus = 'above-limit';
  } else if (actualPrepaymentPct >= config.prepaymentPrivilegePct - 0.5) {
    prepaymentStatus = 'on-track';
  } else {
    prepaymentStatus = 'below-target';
  }
  const isOnTrackForPrepayment = prepaymentStatus === 'on-track';

  // Next renewal metrics
  const nextRenewalMonthIdx = (currentTermIndex + 1) * termMonths;
  const monthsUntilRenewal = Math.max(0, nextRenewalMonthIdx - elapsedAtNow);
  const remainingAmortizationMonthsAtRenewal = Math.max(0, totalAmortizationMonths - nextRenewalMonthIdx);
  const currentTermSummary = termSummaries.find(t => t.termNumber === currentTermIndex + 1);
  const projectedBalanceAtRenewal = currentTermSummary?.endingBalance ?? 0;
  const nextRenewalDate =
    projectedBalanceAtRenewal > PAYOFF_EPSILON
      ? formatYearMonthDate(addMonths(openYM, nextRenewalMonthIdx), openParsed.day)
      : null;

  const renewalMinPayment =
    projectedBalanceAtRenewal > PAYOFF_EPSILON && remainingAmortizationMonthsAtRenewal > 0
      ? calculateCanadianMonthlyPayment(
          projectedBalanceAtRenewal,
          renewalRatePct,
          remainingAmortizationMonthsAtRenewal
        )
      : 0;
  const renewalExtraMonthly = renewalMinPayment * (renewalTopUpPct / 100.0);
  const renewalTotalPayment = renewalMinPayment + renewalExtraMonthly;

  // Yearly breakdown covering all years across baseline & accelerated paths
  const allYears = Array.from(
    new Set([...baseYearEndBal.keys(), ...accYearEndBal.keys()])
  ).sort((a, b) => a - b);

  let lastBase = config.originalPrincipal;
  let lastAcc = config.originalPrincipal;
  const yearlyBreakdown: MortgageYearlyBreakdown[] = allYears.map(year => {
    if (baseYearEndBal.has(year)) lastBase = baseYearEndBal.get(year)!;
    if (accYearEndBal.has(year)) lastAcc = accYearEndBal.get(year)!;
    return {
      year,
      baselineBalance: lastBase,
      acceleratedBalance: lastAcc,
      principalPaid: yearPrincipal.get(year) ?? 0,
      interestPaid: yearInterest.get(year) ?? 0,
    };
  });

  const monthsSaved = Math.max(0, baseMonthIdx - accMonthIdx);
  const totalInterestSaved = Math.max(0, baseTotalInterest - accTotalInterest);
  const principalPaidSoFar = Math.max(0, config.originalPrincipal - currentBalanceAtNow);

  return {
    currentBalance: currentBalanceAtNow,
    currentTermNumber: currentTermIndex + 1,
    currentTermRatePct,
    currentMinPayment,
    currentExtraMonthly,
    currentTotalPayment,
    currentMonthlyPrincipal,
    currentMonthlyInterest,

    prepaymentPrivilegePct: config.prepaymentPrivilegePct,
    actualPrepaymentPct,
    maxAllowedExtraMonthly,
    isOnTrackForPrepayment,
    prepaymentStatus,

    nextRenewalDate,
    monthsUntilRenewal,
    remainingAmortizationMonthsAtRenewal,
    projectedBalanceAtRenewal,
    renewalRatePct,
    renewalMinPayment,
    renewalTopUpPct,
    renewalExtraMonthly,
    renewalTotalPayment,

    baselinePayoffDate,
    acceleratedPayoffDate,
    monthsSaved,
    baselineTotalInterest: baseTotalInterest,
    acceleratedTotalInterest: accTotalInterest,
    totalInterestSaved,
    principalPaidSoFar,

    yearlyBreakdown,
    termSummaries,
  };
}
