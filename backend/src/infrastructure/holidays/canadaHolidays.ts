import { holidayIncludeOptional, holidayProvince } from '../../../../shared/config/env.js';

export interface IHolidayProvider {
  getHolidayDates(years: number[]): Promise<ReadonlySet<string>>;
}

interface CanadaHolidayEntry {
  date?: unknown;
  observedDate?: unknown;
}

interface CanadaHolidaysResponse {
  province?: {
    holidays?: unknown;
  };
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Optional, fail-safe provider backed by https://canada-holidays.ca.
 * - Does nothing if province is null/unset.
 * - Caches successful year lookups in memory.
 * - On any network error, timeout, or bad payload, logs a warning and returns an empty set (never throws).
 */
export class CanadaHolidaysProvider implements IHolidayProvider {
  private yearCache = new Map<number, ReadonlySet<string>>();
  private lastFailureAt = new Map<number, number>();
  private inFlight = new Map<number, Promise<ReadonlySet<string>>>();

  constructor(
    private province: string | null,
    private includeOptional: boolean = false,
    private fetchImpl: typeof fetch = fetch,
    private timeoutMs: number = 3000,
    private failureCooldownMs: number = 15 * 60 * 1000
  ) {}

  public async getHolidayDates(years: number[]): Promise<ReadonlySet<string>> {
    if (!this.province || years.length === 0) {
      return new Set<string>();
    }

    const uniqueYears = Array.from(new Set(years));
    const sets = await Promise.all(uniqueYears.map(year => this.getYearHolidays(year)));
    const combined = new Set<string>();
    for (const set of sets) {
      for (const date of set) {
        combined.add(date);
      }
    }
    return combined;
  }

  private getYearHolidays(year: number): Promise<ReadonlySet<string>> {
    const cached = this.yearCache.get(year);
    if (cached) return Promise.resolve(cached);

    const failedAt = this.lastFailureAt.get(year);
    if (failedAt !== undefined && Date.now() - failedAt < this.failureCooldownMs) {
      return Promise.resolve(new Set<string>());
    }

    const pending = this.inFlight.get(year);
    if (pending) return pending;

    const promise = this.fetchYear(year).finally(() => {
      this.inFlight.delete(year);
    });
    this.inFlight.set(year, promise);
    return promise;
  }

  private async fetchYear(year: number): Promise<ReadonlySet<string>> {
    const optionalQuery = this.includeOptional ? '&optional=true' : '';
    const url = `https://canada-holidays.ca/api/v1/provinces/${this.province}?year=${year}${optionalQuery}`;

    try {
      const response = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as CanadaHolidaysResponse;
      const holidaysRaw = payload?.province?.holidays;
      if (!Array.isArray(holidaysRaw)) {
        throw new Error('Unexpected response shape: missing province.holidays array');
      }

      const dates = new Set<string>();
      for (const entry of holidaysRaw as CanadaHolidayEntry[]) {
        const candidate = typeof entry.observedDate === 'string'
          ? entry.observedDate
          : typeof entry.date === 'string'
            ? entry.date
            : null;
        if (candidate && ISO_DATE_RE.test(candidate)) {
          dates.add(candidate);
        }
      }

      this.yearCache.set(year, dates);
      this.lastFailureAt.delete(year);
      return dates;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[Holidays] Could not fetch ${this.province} holidays for ${year} from canada-holidays.ca (${message}); falling back to Mon-Fri.`);
      this.lastFailureAt.set(year, Date.now());
      return new Set<string>();
    }
  }
}

export const defaultHolidayProvider = new CanadaHolidaysProvider(holidayProvince, holidayIncludeOptional);
