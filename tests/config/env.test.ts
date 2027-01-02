import { describe, it, expect, vi, afterEach } from 'vitest';
import { parseSyncIntervalMinutes, parseCanadianProvince } from '../../shared/config/env.js';

describe('parseSyncIntervalMinutes', () => {
  it('defaults to 60 minutes when unset or empty', () => {
    expect(parseSyncIntervalMinutes(undefined)).toBe(60);
    expect(parseSyncIntervalMinutes('')).toBe(60);
    expect(parseSyncIntervalMinutes('   ')).toBe(60);
  });

  it('parses valid positive numbers', () => {
    expect(parseSyncIntervalMinutes('30')).toBe(30);
    expect(parseSyncIntervalMinutes(' 120 ')).toBe(120);
    expect(parseSyncIntervalMinutes('1')).toBe(1);
  });

  it('clamps positive sub-minute values to 1 minute', () => {
    expect(parseSyncIntervalMinutes('0.5')).toBe(1);
  });

  it('falls back to default for zero, negative, or invalid values', () => {
    expect(parseSyncIntervalMinutes('0')).toBe(60);
    expect(parseSyncIntervalMinutes('-15')).toBe(60);
    expect(parseSyncIntervalMinutes('abc')).toBe(60);
    expect(parseSyncIntervalMinutes('Infinity')).toBe(60);
    expect(parseSyncIntervalMinutes('NaN')).toBe(60);
  });
});

describe('parseCanadianProvince', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns null when unset or empty', () => {
    expect(parseCanadianProvince(undefined)).toBeNull();
    expect(parseCanadianProvince('')).toBeNull();
    expect(parseCanadianProvince('   ')).toBeNull();
  });

  it('accepts valid province codes case-insensitively and trims quotes/whitespace', () => {
    expect(parseCanadianProvince('AB')).toBe('AB');
    expect(parseCanadianProvince('ab')).toBe('AB');
    expect(parseCanadianProvince(' "on" ')).toBe('ON');
    expect(parseCanadianProvince('bc')).toBe('BC');
  });

  it('returns null and warns for invalid province codes', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseCanadianProvince('XX')).toBeNull();
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});
