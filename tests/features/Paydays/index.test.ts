import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  parsePaydaySchedules,
  getPaydaysBeforeMonth,
  type PaydaySchedule,
} from '../../../shared/features/Paydays/index.js';

describe('parsePaydaySchedules', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns empty array when undefined, empty, or whitespace', () => {
    expect(parsePaydaySchedules(undefined)).toEqual([]);
    expect(parsePaydaySchedules('')).toEqual([]);
    expect(parsePaydaySchedules('   ')).toEqual([]);
  });

  it('parses a single schedule object', () => {
    const result = parsePaydaySchedules('{"type":"biweekly","startDate":"2027-01-08","label":"Main"}');
    expect(result).toEqual([{ type: 'biweekly', startDate: '2027-01-08', label: 'Main' }]);
  });

  it('parses a quoted multi-earner array with all supported types', () => {
    const raw =
      '\'[{"type":"weekly","startDate":"2027-01-01"},{"type":"biweekly","startDate":"2027-01-08","label":"A"},{"type":"semimonthly","days":[15,"last"],"adjustWeekends":true,"label":"B"},{"type":"monthly","day":1,"adjustWeekends":true}]\'';
    expect(parsePaydaySchedules(raw)).toEqual([
      { type: 'weekly', startDate: '2027-01-01' },
      { type: 'biweekly', startDate: '2027-01-08', label: 'A' },
      { type: 'semimonthly', days: [15, 'last'], adjustWeekends: true, label: 'B' },
      { type: 'monthly', day: 1, adjustWeekends: true },
    ]);
  });

  it('returns empty array for malformed JSON', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(parsePaydaySchedules('{not valid json')).toEqual([]);
    expect(errSpy).toHaveBeenCalledTimes(1);
  });

  it('skips invalid entries while keeping valid ones', () => {
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const raw = JSON.stringify([
      { type: 'biweekly', startDate: '2027-02-30' }, // invalid calendar date
      { type: 'monthly', day: 0 }, // invalid day
      { type: 'monthly', day: 'last-0-workday' }, // invalid workday offset
      { type: 'monthly', day: 'last-99-workday' }, // out-of-range workday offset
      { type: 'semimonthly', days: [15] }, // wrong tuple length
      { type: 'daily', startDate: '2027-01-01' }, // unsupported type
      { type: 'monthly', day: 'last', label: 'Valid' },
      { type: 'monthly', day: 'last-3-workday', holidays: ['2027-03-26', 'bad-date'], label: 'Workday' },
      { type: 'semimonthly', days: ['first-workday', 'last-workday'], label: 'Bounds' },
      { type: 'monthly', day: '5-workday', label: 'Fifth' },
    ]);
    expect(parsePaydaySchedules(raw)).toEqual([
      { type: 'monthly', day: 'last', label: 'Valid' },
      { type: 'monthly', day: 'last-3-workday', holidays: ['2027-03-26'], label: 'Workday' },
      { type: 'semimonthly', days: ['first-workday', 'last-workday'], label: 'Bounds' },
      { type: 'monthly', day: '5-workday', label: 'Fifth' },
    ]);
    expect(errSpy).toHaveBeenCalledTimes(6);
  });
});

describe('getPaydaysBeforeMonth', () => {
  it('returns undefined when no schedules are configured', () => {
    expect(getPaydaysBeforeMonth([], '202702', new Date(2027, 0, 5))).toBeUndefined();
  });

  it('returns undefined for invalid target month or current/past months', () => {
    const schedules: PaydaySchedule[] = [{ type: 'biweekly', startDate: '2027-01-08' }];
    const now = new Date(2027, 0, 5);
    expect(getPaydaysBeforeMonth(schedules, 'invalid', now)).toBeUndefined();
    expect(getPaydaysBeforeMonth(schedules, '202713', now)).toBeUndefined();
    expect(getPaydaysBeforeMonth(schedules, '202701', now)).toBeUndefined();
    expect(getPaydaysBeforeMonth(schedules, '202612', now)).toBeUndefined();
  });

  it('computes biweekly paydays cumulatively for N+1 and N+2 with past startDate', () => {
    const schedules: PaydaySchedule[] = [{ type: 'biweekly', startDate: '2026-12-25' }];
    const now = new Date(2027, 0, 5); // Jan 5, 2027 -> paydays: Jan 8, Jan 22, Feb 5, Feb 19

    expect(getPaydaysBeforeMonth(schedules, '202702', now)).toEqual({
      count: 2,
      dates: [{ date: '2027-01-08' }, { date: '2027-01-22' }],
    });

    expect(getPaydaysBeforeMonth(schedules, '202703', now)).toEqual({
      count: 4,
      dates: [
        { date: '2027-01-08' },
        { date: '2027-01-22' },
        { date: '2027-02-05' },
        { date: '2027-02-19' },
      ],
    });
  });

  it('includes today when startDate equals today, and handles future startDates', () => {
    const weekly: PaydaySchedule[] = [{ type: 'weekly', startDate: '2027-01-05' }];
    const now = new Date(2027, 0, 5); // Jan 5, 12, 19, 26
    expect(getPaydaysBeforeMonth(weekly, '202702', now)).toEqual({
      count: 4,
      dates: [
        { date: '2027-01-05' },
        { date: '2027-01-12' },
        { date: '2027-01-19' },
        { date: '2027-01-26' },
      ],
    });

    const futureStartDate: PaydaySchedule[] = [{ type: 'biweekly', startDate: '2027-02-10' }];
    expect(getPaydaysBeforeMonth(futureStartDate, '202702', now)).toEqual({
      count: 2,
      dates: [{ date: '2027-01-13' }, { date: '2027-01-27' }],
    });
  });

  it('handles semimonthly clamping and deduplication in February and leap years', () => {
    const schedules: PaydaySchedule[] = [{ type: 'semimonthly', days: [30, 'last'] }];

    // Non-leap Feb 2027: both 30 and 'last' clamp to 2027-02-28 -> deduplicated to 1 occurrence
    expect(getPaydaysBeforeMonth(schedules, '202703', new Date(2027, 1, 1))).toEqual({
      count: 1,
      dates: [{ date: '2027-02-28' }],
    });

    // Leap Feb 2028: both 30 and 'last' clamp to 2028-02-29 -> deduplicated to 1 occurrence
    expect(getPaydaysBeforeMonth(schedules, '202803', new Date(2028, 1, 1))).toEqual({
      count: 1,
      dates: [{ date: '2028-02-29' }],
    });
  });

  it('adjusts weekend paydays to Friday including 1st-of-month rolling into previous month', () => {
    // 2027-05-01 is Saturday -> adjusts to Friday 2027-04-30 (before May 1!)
    // 2027-08-01 is Sunday -> adjusts to Friday 2027-07-30 (before Aug 1!)
    const monthlyFirst: PaydaySchedule[] = [{ type: 'monthly', day: 1, adjustWeekends: true }];

    expect(getPaydaysBeforeMonth(monthlyFirst, '202705', new Date(2027, 3, 15))).toEqual({
      count: 1,
      dates: [{ date: '2027-04-30' }],
    });

    expect(getPaydaysBeforeMonth(monthlyFirst, '202708', new Date(2027, 6, 15))).toEqual({
      count: 1,
      dates: [{ date: '2027-07-30' }],
    });
  });

  it('counts distinct schedules sharing the same date and preserves labels', () => {
    const schedules: PaydaySchedule[] = [
      { type: 'monthly', day: 15, label: 'Partner B' },
      { type: 'semimonthly', days: [15, 'last'], label: 'Partner A' },
    ];

    expect(getPaydaysBeforeMonth(schedules, '202702', new Date(2027, 0, 10))).toEqual({
      count: 3,
      dates: [
        { date: '2027-01-15', label: 'Partner A' },
        { date: '2027-01-15', label: 'Partner B' },
        { date: '2027-01-31', label: 'Partner A' },
      ],
    });
  });

  it('resolves last-3-workday across Jan, Feb, and Mar 2027 and skips holidays', () => {
    const schedules: PaydaySchedule[] = [{ type: 'monthly', day: 'last-3-workday', label: 'Primary' }];

    // Without holidays: Jan 27 (Fri 29, Thu 28, Wed 27), Feb 24 (Fri 26, Thu 25, Wed 24)
    expect(getPaydaysBeforeMonth(schedules, '202703', new Date(2027, 0, 5))).toEqual({
      count: 2,
      dates: [
        { date: '2027-01-27', label: 'Primary' },
        { date: '2027-02-24', label: 'Primary' },
      ],
    });

    // Mar 2027 ends Wed 31 -> Mon-Fri last 3: Wed 31, Tue 30, Mon 29
    expect(getPaydaysBeforeMonth(schedules, '202704', new Date(2027, 2, 1))).toEqual({
      count: 1,
      dates: [{ date: '2027-03-29', label: 'Primary' }],
    });

    // With Easter Monday (2027-03-29) & Good Friday (2027-03-26) as holidays:
    // Last 3 working days in Mar 2027: Wed 31, Tue 30, Thu 25
    const holidays = new Set(['2027-03-26', '2027-03-29']);
    expect(getPaydaysBeforeMonth(schedules, '202704', new Date(2027, 2, 1), holidays)).toEqual({
      count: 1,
      dates: [{ date: '2027-03-25', label: 'Primary' }],
    });
  });

  it('resolves first-workday and adjustWeekends around statutory holidays', () => {
    // 2027-01-01 is Friday (New Year's Day holiday) -> first working day is Mon 2027-01-04
    const firstWorkday: PaydaySchedule[] = [{ type: 'monthly', day: 'first-workday' }];
    const janHolidays = new Set(['2027-01-01']);
    expect(getPaydaysBeforeMonth(firstWorkday, '202702', new Date(2027, 0, 1), janHolidays)).toEqual({
      count: 1,
      dates: [{ date: '2027-01-04' }],
    });

    // Good Friday 2027-03-26: numeric day 26 with adjustWeekends shifts back to Thu 2027-03-25
    const adjusted: PaydaySchedule[] = [
      { type: 'monthly', day: 26, adjustWeekends: true, holidays: ['2027-03-26'] },
    ];
    expect(getPaydaysBeforeMonth(adjusted, '202704', new Date(2027, 2, 1))).toEqual({
      count: 1,
      dates: [{ date: '2027-03-25' }],
    });
  });
});
