// Display helpers (non-money). Money formatting lives in src/money.ts.

/** Progress 0..1 → whole percent. Never shows 100% unless actually complete. */
export function pct(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  if (progress >= 1) return 100;
  return Math.min(99, Math.floor(progress * 100));
}

/** Today's local date as YYYY-MM-DD. */
export function todayYMD(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function errMsg(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

/** Parses a non-negative number like "2" or "0.5" (comma decimal allowed). */
export function parseNonNegative(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (s === '') return 0;
  if (!/^\d*(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
