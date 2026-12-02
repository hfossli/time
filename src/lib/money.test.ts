import { describe, expect, it } from 'vitest';
import type { Project } from '../../shared/types.ts';
import {
  amountFor,
  defaultCurrency,
  formatHours,
  formatMoney,
  formatMoneyCompact,
  parseRate,
} from './money.ts';

const project = (rate: number | null, currency: string): Project => ({
  id: `${currency}-${rate}`,
  name: 'P',
  color: '#5e6ad2',
  rate,
  currency,
  archived: false,
  createdAt: 0,
});

describe('money', () => {
  it('prices billable time to the cent', () => {
    expect(amountFor(7.5 * 3_600_000, 1200)).toBe(9000);
    expect(amountFor(20 * 60_000, 1000)).toBe(333.33);
    expect(amountFor(0, 1500)).toBe(0);
  });

  it('reads rates the way people type them', () => {
    expect(parseRate('1250')).toBe(1250);
    expect(parseRate('1 250')).toBe(1250);
    expect(parseRate('1250,50')).toBe(1250.5);
    expect(parseRate('1,250.50')).toBe(1250.5);
    expect(parseRate('1.250,50')).toBe(1250.5);
    expect(parseRate('1.250')).toBe(1250);
    expect(parseRate('99.5')).toBe(99.5);
    expect(parseRate('kr 1200')).toBe(1200);
    expect(parseRate('1200 NOK')).toBe(1200);
    expect(parseRate('  ')).toBeNull();
    expect(parseRate('abc')).toBeUndefined();
    expect(parseRate('-5')).toBeUndefined();
  });

  it('defaults new projects to the currency your rated projects use most', () => {
    expect(defaultCurrency([])).toBe('NOK');
    expect(defaultCurrency([project(100, 'EUR'), project(90, 'EUR'), project(1000, 'NOK')])).toBe(
      'EUR',
    );
    expect(defaultCurrency([project(null, 'USD')])).toBe('NOK');
  });

  it('formats amounts and decimal hours (en-GB)', () => {
    expect(formatMoney(12500, 'NOK').replace(/\s/g, ' ')).toBe('NOK 12,500');
    expect(formatMoney(1234.5, 'EUR')).toBe('€1,234.50');
    expect(formatMoneyCompact(48_138.5, 'NOK')).toMatch(/^kr\s?48\.1K$/i);
    expect(formatMoneyCompact(131_400, 'NOK')).toMatch(/^kr\s?131K$/i);
    expect(formatMoneyCompact(950, 'EUR')).toBe('€950');
    expect(formatHours(37.5 * 3_600_000)).toBe('37.5');
    expect(formatHours(20 * 60_000)).toBe('0.33');
  });
});
