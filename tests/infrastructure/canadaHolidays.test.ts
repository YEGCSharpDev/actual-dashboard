import { describe, it, expect, vi, afterEach } from 'vitest';
import { CanadaHolidaysProvider } from '../../backend/src/infrastructure/holidays/canadaHolidays.js';

describe('CanadaHolidaysProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('makes no network calls when province is unset', async () => {
    const fetchMock = vi.fn();
    const provider = new CanadaHolidaysProvider(null, false, fetchMock);

    const result = await provider.getHolidayDates([2027]);

    expect(result.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fetches, prefers observedDate, includes optional=true when enabled, and caches results', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        province: {
          holidays: [
            { date: '2027-01-01', observedDate: '2027-01-01', nameEn: 'New Year’s Day' },
            { date: '2027-12-25', observedDate: '2027-12-27', nameEn: 'Christmas Day' },
          ],
        },
      }),
    });

    const provider = new CanadaHolidaysProvider('AB', true, fetchMock);

    const first = await provider.getHolidayDates([2027, 2027]);
    const second = await provider.getHolidayDates([2027]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://canada-holidays.ca/api/v1/provinces/AB?year=2027&optional=true',
      expect.objectContaining({ signal: expect.any(AbortSignal) })
    );
    expect(Array.from(first).sort()).toEqual(['2027-01-01', '2027-12-27']);
    expect(Array.from(second).sort()).toEqual(['2027-01-01', '2027-12-27']);
  });

  it('fails gracefully on network error and respects failure cooldown', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi.fn().mockRejectedValue(new Error('network unreachable'));

    const provider = new CanadaHolidaysProvider('AB', false, fetchMock, 3000, 60_000);

    const first = await provider.getHolidayDates([2027]);
    const second = await provider.getHolidayDates([2027]);

    expect(first.size).toBe(0);
    expect(second.size).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it('fails gracefully on non-OK HTTP status or unexpected response shape', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ unexpected: true }) });

    const provider = new CanadaHolidaysProvider('AB', false, fetchMock, 3000, 0);

    expect((await provider.getHolidayDates([2027])).size).toBe(0);
    expect((await provider.getHolidayDates([2028])).size).toBe(0);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });
});
