import i18n from './index';

/** A number written the way the active language writes it. */
export function formatNumber(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(i18n.language, options).format(value);
}

/**
 * A number as shown in a box the visitor can type in: the language's decimal
 * mark but no thousands separator, so that what is shown can be read back by
 * `parseDecimal`.
 */
export function formatInputNumber(value: number): string {
  return formatNumber(value, { useGrouping: false, maximumFractionDigits: 4 });
}

/**
 * Reads a typed number. A comma and a point both count as the decimal mark in
 * every language, because people type either. Null for anything else.
 */
export function parseDecimal(text: string): number | null {
  // Some languages write negatives with a true minus sign (U+2212).
  const cleaned = text.trim().replace('\u2212', '-');
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)$/.test(cleaned)) return null;
  const value = Number(cleaned.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

export function formatDate(value: Date | string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(i18n.language, options).format(typeof value === 'string' ? new Date(value) : value);
}
