/** "0.01 ms", "0.8 ms", "12 ms": enough precision to check by hand. */
export function formatMs(ms: number): string {
  if (ms > 0 && ms < 0.1) return `${Number(ms.toPrecision(1))} ms`;
  return `${ms < 10 ? ms.toFixed(1) : Math.round(ms).toLocaleString('en-US')} ms`;
}

/** "$0.0208", "$0.50", "$15.18", "$1,482": cents only while they matter. */
export function formatDollars(dollars: number): string {
  if (dollars > 0 && dollars < 1) {
    // Hourly prices like $0.0208 need more than cents to stay exact.
    const cents = dollars.toFixed(2);
    return Number(cents) === dollars
      ? `$${cents}`
      : `$${Number(dollars.toPrecision(3))}`;
  }
  return dollars < 100
    ? `$${dollars.toFixed(2)}`
    : `$${Math.round(dollars).toLocaleString('en-US')}`;
}

/** "579", "1,736", "0.58": whole numbers once they're big enough. */
export function formatNumber(value: number): string {
  if (value !== 0 && Math.abs(value) < 10) {
    return Number(value.toPrecision(2)).toLocaleString('en-US');
  }
  return Math.round(value).toLocaleString('en-US');
}
