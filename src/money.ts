// Money helpers. Storage is integer sen; UI shows RM.

/** Parse user input like "1,234.50" or "RM 800" into sen. Returns null if invalid. */
export function parseRM(input: string): number | null {
  const cleaned = input.replace(/rm/i, '').replace(/[,\s]/g, '');
  if (cleaned === '') return null;
  if (!/^-?\d*(\.\d{0,2})?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** Format sen as "RM 1,234.50" (decimals hidden when whole: "RM 1,234"). */
export function formatRM(sen: number, opts: { decimals?: 'auto' | 'always' } = {}): string {
  const neg = sen < 0;
  const abs = Math.abs(sen);
  const whole = abs % 100 === 0 && opts.decimals !== 'always';
  const str = (abs / 100).toLocaleString('en-MY', {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  });
  return `${neg ? '-' : ''}RM ${str}`;
}

/** sen -> plain number string for an <input> value, e.g. 80000 -> "800" */
export function senToInput(sen: number): string {
  return sen % 100 === 0 ? String(sen / 100) : (sen / 100).toFixed(2);
}
