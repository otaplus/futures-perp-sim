export function fmt(value, decimals = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '--';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtPrice(value, precision = 2) {
  return fmt(value, precision);
}

export function fmtQty(value, precision = 3) {
  return fmt(value, precision);
}

export function fmtUsdt(value, decimals = 2) {
  const n = Number(value || 0);
  return `${n < 0 ? '-' : ''}$${fmt(Math.abs(n), decimals)}`;
}

export function fmtPct(value, decimals = 2) {
  const n = Number(value || 0);
  return `${n >= 0 ? '+' : ''}${fmt(n, decimals)}%`;
}

export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString('es-ES', { hour12: false });
}

export function fmtCompact(value) {
  const n = Number(value || 0);
  if (n >= 1e9) return fmt(n / 1e9, 2) + 'B';
  if (n >= 1e6) return fmt(n / 1e6, 2) + 'M';
  if (n >= 1e3) return fmt(n / 1e3, 2) + 'K';
  return fmt(n, 2);
}

export function stepDecimals(step) {
  if (!step || step <= 0) return 2;
  const s = String(step);
  if (s.includes('e-')) {
    const exp = Number(s.split('e-')[1]);
    return exp;
  }
  const dot = s.indexOf('.');
  return dot === -1 ? 0 : s.length - dot - 1;
}

export function roundToStep(value, step) {
  if (!step || step <= 0) return Number(value);
  const d = stepDecimals(step);
  return Number((Math.round(value / step) * step).toFixed(Math.max(d, 8)));
}
