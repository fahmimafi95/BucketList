// Small en/ms string table for share cards and text. Kept local so src/share
// does not depend on the app's i18n module.
import type { Language } from '../types';

export interface ShareStrings {
  appName: string;
  title: string;
  pool: string;
  saved: string;
  toRecover: string;
  totalLeave: string;
  unallocated: string;
  paid: string;
  buffer: string;
  breakdown: string;
  noGoals: string;
  months: readonly string[];
  /** e.g. "3 days leave" / "3 hari cuti" */
  leave: (days: number) => string;
  /** e.g. "3 days" / "3 hari" */
  days: (days: number) => string;
}

const fmtDays = (d: number) => (Number.isInteger(d) ? String(d) : String(Math.round(d * 10) / 10));

export const STRINGS: Record<Language, ShareStrings> = {
  en: {
    appName: 'BucketList',
    title: 'My Savings Goals',
    pool: 'Pool balance',
    saved: 'Saved',
    toRecover: 'To recover',
    totalLeave: 'Total leave',
    unallocated: 'Unallocated',
    paid: 'Paid ✓',
    buffer: 'Buffer / Other',
    breakdown: 'Breakdown',
    noGoals: 'No active goals',
    months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
    leave: (d) => `${fmtDays(d)} ${d > 1 || d === 0 ? 'days' : 'day'} leave`,
    days: (d) => `${fmtDays(d)} ${d > 1 || d === 0 ? 'days' : 'day'}`,
  },
  ms: {
    appName: 'BucketList',
    title: 'Matlamat Simpanan Saya',
    pool: 'Baki tabung',
    saved: 'Terkumpul',
    toRecover: 'Perlu dipulihkan',
    totalLeave: 'Jumlah cuti',
    unallocated: 'Belum diperuntukkan',
    paid: 'Dibayar ✓',
    buffer: 'Penampan / Lain-lain',
    breakdown: 'Pecahan',
    noGoals: 'Tiada matlamat aktif',
    months: ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'],
    leave: (d) => `${fmtDays(d)} hari cuti`,
    days: (d) => `${fmtDays(d)} hari`,
  },
};

export function strings(lang: Language): ShareStrings {
  return STRINGS[lang] ?? STRINGS.en;
}
