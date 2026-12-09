/** Hourly rates, billable amounts and how they're shown. */

import { locale } from './i18n.ts';
import type { Project } from '../../shared/types.ts';

/** Offered in the project dialog; any ISO 4217 code works. */
export const CURRENCIES = ['NOK', 'SEK', 'DKK', 'EUR', 'USD', 'GBP', 'CHF'];
export const FALLBACK_CURRENCY = 'NOK';

const HOUR = 3_600_000;

export const hoursOf = (ms: number) => ms / HOUR;

/** What `ms` of billable time costs at `rate` per hour, rounded to cents (øre). */
export function amountFor(ms: number, rate: number): number {
  return Math.round(hoursOf(ms) * rate * 100) / 100;
}

/** The currency a new project gets: the one your projects with a rate use most. */
export function defaultCurrency(projects: Iterable<Project>): string {
  const counts = new Map<string, number>();
  for (const p of projects)
    if (p.rate !== null) counts.set(p.currency, (counts.get(p.currency) ?? 0) + 1);
  let best = FALLBACK_CURRENCY;
  let most = 0;
  for (const [currency, n] of counts) if (n > most) [best, most] = [currency, n];
  return best;
}

/**
 * Reads a typed rate: `1250`, `1 250`, `1250,50`, `1,250.50`, `1.250`, `kr 1200`, `1200 NOK`.
 * A separator followed by exactly three digits groups thousands; otherwise it's the decimal mark.
 * Returns null for an empty field (no rate) and undefined when it isn't a number.
 */
export function parseRate(input: string): number | null | undefined {
  const text = input.replace(/[\s  ]/g, '').replace(/^[^\d.,-]+|[^\d.,]+$/g, '');
  if (!input.trim()) return null;
  if (!/^\d[\d.,]*$/.test(text)) return undefined;
  const lastSep = Math.max(text.lastIndexOf(','), text.lastIndexOf('.'));
  let normalized = text;
  if (lastSep >= 0) {
    const decimals = text.length - lastSep - 1;
    const both = text.includes(',') && text.includes('.');
    const decimal = both || decimals !== 3 ? text[lastSep] : null;
    normalized = text
      .split('')
      .map((ch, i) => (ch === ',' || ch === '.' ? (i === lastSep && decimal ? '.' : '') : ch))
      .join('');
  }
  const value = Number(normalized);
  return Number.isFinite(value) && value <= 10_000_000 ? value : undefined;
}

const fmtCache = new Map<string, Intl.NumberFormat>();
function numberFormat(key: string, make: () => Intl.NumberFormat) {
  let f = fmtCache.get(key);
  if (!f) fmtCache.set(key, (f = make()));
  return f;
}

/** `NOK 12,500` / `NOK 1,234.50` (decimals only when there are øre/cents). */
export function formatMoney(amount: number, currency: string): string {
  const cents = Math.round(amount * 100) % 100 !== 0;
  return numberFormat(`${currency}|${cents}`, () => {
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        minimumFractionDigits: cents ? 2 : 0,
        maximumFractionDigits: cents ? 2 : 0,
      });
    } catch {
      return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
    }
  }).format(amount);
}

/** Short form for small spaces: `kr 48.1K`, `kr 131K`, `€950` (3 significant digits). */
export function formatMoneyCompact(amount: number, currency: string): string {
  return numberFormat(`compact|${currency}`, () => {
    try {
      return new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
        notation: 'compact',
        maximumSignificantDigits: 3,
      });
    } catch {
      return new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 });
    }
  }).format(amount);
}

/** Decimal hours for billing: `37.5`, `0.25`. */
export function formatHours(ms: number): string {
  return numberFormat(
    'hours',
    () => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }),
  ).format(Math.round(hoursOf(ms) * 100) / 100);
}

/** A number for a spreadsheet cell: the locale's decimal mark, no grouping (`1250,5` in Norway). */
export function sheetNumber(value: number): string {
  return numberFormat(
    'sheet',
    () => new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 2 }),
  ).format(Math.round(value * 100) / 100);
}
