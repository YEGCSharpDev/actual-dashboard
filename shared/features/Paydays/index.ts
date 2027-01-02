import type { PaydayOccurrence, PaydaySummary } from '../../types/BudgetEnvelope.js';

export type WorkdaySpec =
  | 'last-workday'
  | 'first-workday'
  | `last-${number}-workday`
  | `${number}-workday`;

export type DayOfMonth = number | 'last' | WorkdaySpec;

export type PaydaySchedule =
  | { type: 'weekly'; startDate: string; label?: string }
  | { type: 'biweekly'; startDate: string; label?: string }
  | { type: 'semimonthly'; days: [DayOfMonth, DayOfMonth]; adjustWeekends?: boolean; holidays?: string[]; label?: string }
  | { type: 'monthly'; day: DayOfMonth; adjustWeekends?: boolean; holidays?: string[]; label?: string };

const MS_PER_DAY = 24 * 60 * 60 * 1000;

interface CalendarDate {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

type ParsedWorkdaySpec =
  | { direction: 'start'; offset: number }
  | { direction: 'end'; offset: number };

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function toDayNum(date: CalendarDate): number {
  return Math.floor(Date.UTC(date.year, date.month - 1, date.day) / MS_PER_DAY);
}

function fromDayNum(dayNum: number): CalendarDate {
  const d = new Date(dayNum * MS_PER_DAY);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

function formatIsoDate(date: CalendarDate): string {
  return `${date.year}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`;
}

function parseIsoDate(raw: string): CalendarDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) return null;
  if (day < 1 || day > daysInMonth(year, month)) return null;
  return { year, month, day };
}

function parseTargetMonth(raw: string): { year: number; month: number } | null {
  const match = /^(\d{4})(\d{2})$/.exec(raw);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function parseWorkdaySpec(value: string): ParsedWorkdaySpec | null {
  if (value === 'last-workday') return { direction: 'end', offset: 1 };
  if (value === 'first-workday') return { direction: 'start', offset: 1 };

  const lastMatch = /^last-(\d+)-workday$/.exec(value);
  if (lastMatch) {
    const offset = Number(lastMatch[1]);
    if (offset >= 1 && offset <= 23) return { direction: 'end', offset };
    return null;
  }

  const startMatch = /^(\d+)-workday$/.exec(value);
  if (startMatch) {
    const offset = Number(startMatch[1]);
    if (offset >= 1 && offset <= 23) return { direction: 'start', offset };
    return null;
  }

  return null;
}

function isWorkingDay(dayNum: number, holidayDates: ReadonlySet<string>): boolean {
  const weekday = new Date(dayNum * MS_PER_DAY).getUTCDay(); // 0 = Sun, 6 = Sat
  if (weekday === 0 || weekday === 6) return false;
  if (holidayDates.size === 0) return true;
  return !holidayDates.has(formatIsoDate(fromDayNum(dayNum)));
}

function isValidDayOfMonth(value: unknown): value is DayOfMonth {
  if (value === 'last') return true;
  if (typeof value === 'string') return parseWorkdaySpec(value) !== null;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31;
}

function parseHolidaysArray(raw: unknown): string[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter((item): item is string => typeof item === 'string' && parseIsoDate(item) !== null);
  return valid.length > 0 ? valid : undefined;
}

function validateSchedule(raw: unknown): PaydaySchedule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === 'string' && obj.label.trim().length > 0 ? obj.label.trim() : undefined;
  const adjustWeekends = typeof obj.adjustWeekends === 'boolean' ? obj.adjustWeekends : undefined;
  const holidays = parseHolidaysArray(obj.holidays);

  if (obj.type === 'weekly' || obj.type === 'biweekly') {
    if (typeof obj.startDate !== 'string' || !parseIsoDate(obj.startDate)) {
      return null;
    }
    return label ? { type: obj.type, startDate: obj.startDate, label } : { type: obj.type, startDate: obj.startDate };
  }

  if (obj.type === 'semimonthly') {
    if (!Array.isArray(obj.days) || obj.days.length !== 2) {
      return null;
    }
    const [d1, d2] = obj.days;
    if (!isValidDayOfMonth(d1) || !isValidDayOfMonth(d2)) {
      return null;
    }
    const schedule: PaydaySchedule = { type: 'semimonthly', days: [d1, d2] };
    if (adjustWeekends !== undefined) schedule.adjustWeekends = adjustWeekends;
    if (holidays) schedule.holidays = holidays;
    if (label) schedule.label = label;
    return schedule;
  }

  if (obj.type === 'monthly') {
    if (!isValidDayOfMonth(obj.day)) {
      return null;
    }
    const schedule: PaydaySchedule = { type: 'monthly', day: obj.day };
    if (adjustWeekends !== undefined) schedule.adjustWeekends = adjustWeekends;
    if (holidays) schedule.holidays = holidays;
    if (label) schedule.label = label;
    return schedule;
  }

  return null;
}

/**
 * Parses ACTUAL_PAYDAYS env var JSON into validated PaydaySchedule objects.
 * Accepts either a single schedule object or an array of schedules.
 * Invalid JSON or invalid individual entries are logged and skipped.
 */
export function parsePaydaySchedules(raw: string | undefined): PaydaySchedule[] {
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
    console.error(`Failed to parse ACTUAL_PAYDAYS JSON: "${raw}"`, err);
    return [];
  }

  const candidates = Array.isArray(parsed) ? parsed : [parsed];
  const valid: PaydaySchedule[] = [];

  for (const candidate of candidates) {
    const schedule = validateSchedule(candidate);
    if (schedule) {
      valid.push(schedule);
    } else {
      console.error('Skipping invalid entry in ACTUAL_PAYDAYS:', candidate);
    }
  }

  return valid;
}

function getWorkingDaysInMonth(year: number, month: number, holidayDates: ReadonlySet<string>): number[] {
  const maxDay = daysInMonth(year, month);
  const result: number[] = [];
  for (let day = 1; day <= maxDay; day += 1) {
    const dn = toDayNum({ year, month, day });
    if (isWorkingDay(dn, holidayDates)) {
      result.push(dn);
    }
  }
  return result;
}

function resolveDayOfMonthToDayNum(
  year: number,
  month: number,
  spec: DayOfMonth,
  adjustWeekends: boolean,
  holidayDates: ReadonlySet<string>
): number | null {
  if (typeof spec === 'string' && spec !== 'last') {
    const workdaySpec = parseWorkdaySpec(spec);
    if (!workdaySpec) return null;
    const workingDays = getWorkingDaysInMonth(year, month, holidayDates);
    if (workingDays.length === 0) return null;
    if (workdaySpec.direction === 'start') {
      const idx = Math.min(workdaySpec.offset - 1, workingDays.length - 1);
      return workingDays[idx];
    }
    const idx = Math.max(0, workingDays.length - workdaySpec.offset);
    return workingDays[idx];
  }

  const maxDay = daysInMonth(year, month);
  let candidate = toDayNum({ year, month, day: spec === 'last' ? maxDay : Math.min(spec, maxDay) });
  if (adjustWeekends) {
    while (!isWorkingDay(candidate, holidayDates)) {
      candidate -= 1;
    }
  }
  return candidate;
}

function mergeHolidays(
  externalHolidays: ReadonlySet<string> | undefined,
  scheduleHolidays: string[] | undefined
): ReadonlySet<string> {
  if (!scheduleHolidays || scheduleHolidays.length === 0) {
    return externalHolidays ?? new Set<string>();
  }
  const merged = new Set<string>(externalHolidays);
  for (const date of scheduleHolidays) {
    merged.add(date);
  }
  return merged;
}

function collectSchedulePaydays(
  schedule: PaydaySchedule,
  startDayNum: number,
  endExclusiveDayNum: number,
  externalHolidays: ReadonlySet<string> | undefined
): PaydayOccurrence[] {
  const dayNums = new Set<number>();

  if (schedule.type === 'weekly' || schedule.type === 'biweekly') {
    const startDate = parseIsoDate(schedule.startDate);
    if (!startDate) return [];
    const startDateDayNum = toDayNum(startDate);
    const stepDays = schedule.type === 'weekly' ? 7 : 14;
    const stepsFromStartDate = Math.ceil((startDayNum - startDateDayNum) / stepDays);
    for (let current = startDateDayNum + stepsFromStartDate * stepDays; current < endExclusiveDayNum; current += stepDays) {
      dayNums.add(current);
    }
  } else {
    const holidayDates = mergeHolidays(externalHolidays, schedule.holidays);
    const startCal = fromDayNum(startDayNum);
    const endCal = fromDayNum(endExclusiveDayNum);
    const specs: DayOfMonth[] = schedule.type === 'monthly' ? [schedule.day] : schedule.days;

    // Include endCal's month so a payday on the 1st shifted back from a weekend/holiday lands in [start, end)
    let year = startCal.year;
    let month = startCal.month;
    while (year < endCal.year || (year === endCal.year && month <= endCal.month)) {
      for (const spec of specs) {
        const candidate = resolveDayOfMonthToDayNum(
          year,
          month,
          spec,
          Boolean(schedule.adjustWeekends),
          holidayDates
        );
        if (candidate !== null && candidate >= startDayNum && candidate < endExclusiveDayNum) {
          dayNums.add(candidate);
        }
      }
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }

  return Array.from(dayNums)
    .sort((a, b) => a - b)
    .map(dn => {
      const date = formatIsoDate(fromDayNum(dn));
      return schedule.label ? { date, label: schedule.label } : { date };
    });
}

/**
 * Computes all payday occurrences cumulatively in [today, 1st of targetMonthYYYYMM).
 * Returns undefined if no schedules are configured, the target month is invalid,
 * or the target month has already started (current or past month).
 */
export function getPaydaysBeforeMonth(
  schedules: PaydaySchedule[],
  targetMonthYYYYMM: string,
  now: Date = new Date(),
  externalHolidays?: ReadonlySet<string>
): PaydaySummary | undefined {
  if (schedules.length === 0) return undefined;

  const target = parseTargetMonth(targetMonthYYYYMM);
  if (!target) return undefined;

  const todayDayNum = toDayNum({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
  const monthStartDayNum = toDayNum({ year: target.year, month: target.month, day: 1 });

  if (monthStartDayNum <= todayDayNum) {
    return undefined;
  }

  const dates: PaydayOccurrence[] = [];
  for (const schedule of schedules) {
    dates.push(...collectSchedulePaydays(schedule, todayDayNum, monthStartDayNum, externalHolidays));
  }

  dates.sort((a, b) => {
    const byDate = a.date.localeCompare(b.date);
    if (byDate !== 0) return byDate;
    return (a.label ?? '').localeCompare(b.label ?? '');
  });

  return {
    count: dates.length,
    dates,
  };
}
