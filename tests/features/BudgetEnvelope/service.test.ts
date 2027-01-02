import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BudgetEnvelopeService } from '../../../backend/src/features/BudgetEnvelope/service.js';
import type { IDbClient } from '../../../backend/src/infrastructure/db/IDbClient.js';

describe('BudgetEnvelope Service', () => {
  let mockDbClient: IDbClient;
  let service: BudgetEnvelopeService;

  beforeEach(() => {
    mockDbClient = {
      query: vi.fn()
    };
    service = new BudgetEnvelopeService(mockDbClient);
  });

  describe('getEnvelopeHealth', () => {
    it('should calculate underfunded amounts for the current and two future months', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValueOnce([
        { month: '202406', underfunded: 50.50 },
        { month: '202408', underfunded: 100.00 }
      ]);

      const selectedMonth = '2024-06';
      const result = await service.getEnvelopeHealth(selectedMonth);

      expect(queryMock).toHaveBeenCalledTimes(1);
      expect(queryMock).toHaveBeenCalledWith(expect.any(String), ['202406', '202407', '202408']);

      expect(result).toHaveLength(3);
      expect(result[0]).toEqual({
        month: '202406',
        underfunded: 50.50,
        overbudget: 0,
        underbudget: 0,
      });
      expect(result[1]).toEqual({
        month: '202407',
        underfunded: 0,
        overbudget: 0,
        underbudget: 0,
      });
      expect(result[2]).toEqual({
        month: '202408',
        underfunded: 100.00,
        overbudget: 0,
        underbudget: 0,
      });
    });

    it('should handle December to January rollover correctly', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValue([{ month: '202412', underfunded: 10.00 }]);

      const selectedMonth = '2024-12';
      const result = await service.getEnvelopeHealth(selectedMonth);

      expect(queryMock).toHaveBeenCalledTimes(1);
      expect(queryMock).toHaveBeenCalledWith(expect.any(String), ['202412', '202501', '202502']);

      expect(result[0].month).toBe('202412');
      expect(result[1].month).toBe('202501');
      expect(result[2].month).toBe('202502');
    });

    it('should handle empty result sets gracefully', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValue([]);

      const result = await service.getEnvelopeHealth('2024-06');

      expect(result[0].underfunded).toBe(0);
      expect(result[1].underfunded).toBe(0);
      expect(result[2].underfunded).toBe(0);
    });

    it('should handle null values from the sum gracefully', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValue([{ underfunded: null }]);

      const result = await service.getEnvelopeHealth('2024-06');

      expect(result[0].underfunded).toBe(0);
      expect(result[1].underfunded).toBe(0);
      expect(result[2].underfunded).toBe(0);
    });

    it('should attach cumulative paydaysBeforeStart only for future months when schedules are configured', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValueOnce([
        { month: '202702', underfunded: 450 },
        { month: '202703', underfunded: 1200 },
      ]);

      const scheduledService = new BudgetEnvelopeService(
        mockDbClient,
        [
          { type: 'biweekly', startDate: '2027-01-08', label: 'Primary' },
          { type: 'semimonthly', days: [15, 'last'], label: 'Partner' },
        ],
        () => new Date(2027, 0, 5)
      );

      const result = await scheduledService.getEnvelopeHealth('2027-01');

      expect(result).toHaveLength(3);
      expect(result[0].paydaysBeforeStart).toBeUndefined();
      expect(result[1].paydaysBeforeStart).toEqual({
        count: 4,
        dates: [
          { date: '2027-01-08', label: 'Primary' },
          { date: '2027-01-15', label: 'Partner' },
          { date: '2027-01-22', label: 'Primary' },
          { date: '2027-01-31', label: 'Partner' },
        ],
      });
      expect(result[2].paydaysBeforeStart).toEqual({
        count: 8,
        dates: [
          { date: '2027-01-08', label: 'Primary' },
          { date: '2027-01-15', label: 'Partner' },
          { date: '2027-01-22', label: 'Primary' },
          { date: '2027-01-31', label: 'Partner' },
          { date: '2027-02-05', label: 'Primary' },
          { date: '2027-02-15', label: 'Partner' },
          { date: '2027-02-19', label: 'Primary' },
          { date: '2027-02-28', label: 'Partner' },
        ],
      });
    });

    it('should pass fetched holiday dates when computing last-3-workday paydays', async () => {
      const queryMock = vi.mocked(mockDbClient.query);
      queryMock.mockResolvedValueOnce([]);

      const getHolidayDates = vi.fn().mockResolvedValue(new Set(['2027-03-26', '2027-03-29']));
      const holidayService = new BudgetEnvelopeService(
        mockDbClient,
        [{ type: 'monthly', day: 'last-3-workday', label: 'Primary' }],
        () => new Date(2027, 2, 1),
        { getHolidayDates }
      );

      const result = await holidayService.getEnvelopeHealth('2027-03');

      expect(getHolidayDates).toHaveBeenCalledTimes(1);
      expect(getHolidayDates).toHaveBeenCalledWith([2027]);
      expect(result[0].paydaysBeforeStart).toBeUndefined();
      // Mar 2027 with Good Friday (Mar 26) and Easter Monday (Mar 29) skipped -> Mar 25
      expect(result[1].paydaysBeforeStart).toEqual({
        count: 1,
        dates: [{ date: '2027-03-25', label: 'Primary' }],
      });
    });
  });
});
