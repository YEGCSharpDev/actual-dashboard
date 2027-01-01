import type { PaydayOccurrence, PaydaySummary } from '../../types/BudgetEnvelope.js';

export type DayOfMonth = number | 'last';

export type PaydaySchedule =
  | { type: 'weekly'; startDate: string; label?: string }
  | { type: 'biweekly'; startDate: string; label?: string }
  | { type: 'semimonthly'; days: [DayOfMonth, DayOfMonth]; adjustWeekends?: boolean; label?: string }
  | { type: 'monthly'; day: DayOfMonth; adjustWeekends?: boolean; label?: string };

const MS_PER_DAY = 24 * 60 * 60 * 1000;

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

function adjustWeekendToFriday(dayNum: number): number {
  const weekday = new Date(dayNum * MS_PER_DAY).getUTCDay(); // 0 = Sun, 6 = Sat
  if (weekday === 6) return dayNum - 1;
  if (weekday === 0) return dayNum - 2;
  return dayNum;
}

function isValidDayOfMonth(value: unknown): value is DayOfMonth {
  if (value === 'last') return true;
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 31;
}

function validateSchedule(raw: unknown): PaydaySchedule | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const label = typeof obj.label === 'string' && obj.label.trim().length > 0 ? obj.label.trim() : undefined;
  const adjustWeekends = typeof obj.adjustWeekends === 'boolean' ? obj.adjustWeekends : undefined;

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
    if (label) schedule.label = label;
    return schedule;
  }

  if (obj.type === 'monthly') {
    if (!isValidDayOfMonth(obj.day)) {
      return null;
    }
    const schedule: PaydaySchedule = { type: 'monthly', day: obj.day };
    if (adjustWeekends !== undefined) schedule.adjustWeekends = adjustWeekends;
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

function resolveDayOfMonth(year: number, month: number, spec: DayOfMonth): number {
  const maxDay = daysInMonth(year, month);
  return spec === 'last' ? maxDay : Math.min(spec, maxDay);
}

function collectSchedulePaydays(
  schedule: PaydaySchedule,
  startDayNum: number,
  endExclusiveDayNum: number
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
    const startCal = fromDayNum(startDayNum);
    const endCal = fromDayNum(endExclusiveDayNum);
    const specs: DayOfMonth[] = schedule.type === 'monthly' ? [schedule.day] : schedule.days;

    // Include endCal's month so a payday on the 1st shifted back from a weekend lands in [start, end)
    let year = startCal.year;
    let month = startCal.month;
    while (year < endCal.year || (year === endCal.year && month <= endCal.month)) {
      for (const spec of specs) {
        let candidate = toDayNum({ year, month, day: resolveDayOfMonth(year, month, spec) });
        if (schedule.adjustWeekends) {
          candidate = adjustWeekendToFriday(candidate);
        }
        if (candidate >= startDayNum && candidate < endExclusiveDayNum) {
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
  now: Date = new Date()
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
    dates.push(...collectSchedulePaydays(schedule, todayDayNum, monthStartDayNum));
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
