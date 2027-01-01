import { describe, it, expect } from 'vitest';
import { parseSyncIntervalMinutes } from '../../shared/config/env.js';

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
