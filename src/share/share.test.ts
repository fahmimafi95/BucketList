import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Goal, Subgoal } from '../types';
import type { Summary } from '../engine/types';
import { goalText, shareOrDownload, summaryText } from './index';
import { emojiBar, formatDate, percent, shareFilename, truncate } from './format';
import { barFillWidth, goalLayout, summaryLayout, SUM_ROW_H, GAP } from './layout';

const meta = { createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' };

const goals: Goal[] = [
  { ...meta, id: 'g1', name: 'Umrah', emoji: '🕋', color: '#0f766e', priority: 1, leaveDays: 10, buffer: 50000, notes: 'secret', status: 'active' },
  { ...meta, id: 'g2', name: 'Japan trip', emoji: '🗾', color: '#dc2626', priority: 2, leaveDays: 0, buffer: 0, notes: '', status: 'active' },
];

const subgoals: Subgoal[] = [
  { ...meta, id: 's1', goalId: 'g1', name: 'Flight', budget: 75000, order: 0, notes: '', paid: true, actualCost: 75000 },
  { ...meta, id: 's2', goalId: 'g1', name: 'Hotel', budget: 200000, order: 1, notes: '', paid: false },
];

const summary: Summary = {
  balance: 130000,
  toRecover: 2500,
  activeBudgetTotal: 625000,
  activeSavedTotal: 205000,
  unallocated: 0,
  leaveDaysTotal: 10,
  goals: [
    {
      goalId: 'g1', budget: 325000, saved: 205000, remaining: 120000, progress: 205000 / 325000,
      bufferBudget: 50000, bufferAllocated: 0, readyToAchieve: false,
      subgoals: [
        { subgoalId: 's1', budget: 75000, allocated: 0, paid: true, actualCost: 75000, progress: 1 },
        { subgoalId: 's2', budget: 200000, allocated: 130000, paid: false, progress: 0.65 },
      ],
    },
    {
      goalId: 'g2', budget: 300000, saved: 0, remaining: 300000, progress: 0,
      bufferBudget: 0, bufferAllocated: 0, readyToAchieve: false, subgoals: [],
    },
  ],
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 29, 10, 0, 0));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('summaryText', () => {
  it('renders the English summary', () => {
    expect(summaryText({ summary, goals, lang: 'en' })).toBe(
      [
        '*BucketList — My Savings Goals*',
        '29 Nov 2026',
        '',
        '💰 Pool balance: *RM 1,300*',
        '🎯 Saved: RM 2,050 / RM 6,250 (32%)',
        '🔴 To recover: *RM 25*',
        '',
        '*#1 🕋 Umrah*',
        '🟩🟩🟩🟩🟩🟩⬜⬜⬜⬜ 63%',
        'RM 2,050 / RM 3,250 · 10 days leave',
        '',
        '*#2 🗾 Japan trip*',
        '⬜⬜⬜⬜⬜⬜⬜⬜⬜⬜ 0%',
        'RM 0 / RM 3,000',
        '',
        '🏖️ Total leave: 10 days',
      ].join('\n'),
    );
  });

  it('renders Malay, hides to-recover when 0 and shows unallocated', () => {
    const s: Summary = { ...summary, toRecover: 0, unallocated: 12345, goals: [summary.goals[1]], leaveDaysTotal: 0.5 };
    const out = summaryText({ summary: s, goals, lang: 'ms' });
    expect(out).toContain('*BucketList — Matlamat Simpanan Saya*');
    expect(out).toContain('29 Nov 2026');
    expect(out).not.toContain('Perlu dipulihkan');
    expect(out).not.toContain('Umrah');
    expect(out).toContain('🏖️ Jumlah cuti: 0.5 hari');
    expect(out).toContain('✨ Belum diperuntukkan: RM 123.45');
  });

  it('handles no active goals', () => {
    const s: Summary = { ...summary, goals: [], toRecover: 0 };
    expect(summaryText({ summary: s, goals, lang: 'en' })).toContain('_No active goals_');
  });
});

describe('goalText', () => {
  it('renders subgoals in fill order then buffer, without notes', () => {
    const out = goalText({ summary, goals, subgoals, goalId: 'g1', lang: 'en' });
    expect(out).toBe(
      [
        '*#1 🕋 Umrah*',
        '29 Nov 2026',
        '',
        '🟩🟩🟩🟩🟩🟩⬜⬜⬜⬜ 63%',
        '💰 *RM 2,050* / RM 3,250',
        '🏖️ 10 days leave',
        '',
        '*Breakdown*',
        '✅ Flight — Paid ✓ RM 750',
        '▫️ Hotel: RM 1,300 / RM 2,000 (65%)',
        '▫️ Buffer / Other: RM 0 / RM 500 (0%)',
      ].join('\n'),
    );
    expect(out).not.toContain('secret');
  });

  it('renders Malay and omits buffer/leave when zero', () => {
    const out = goalText({ summary, goals, subgoals, goalId: 'g2', lang: 'ms' });
    expect(out).toContain('*#2 🗾 Japan trip*');
    expect(out).not.toContain('Penampan');
    expect(out).not.toContain('cuti');
    expect(out).not.toContain('Pecahan');
  });

  it('uses Malay labels for paid and buffer', () => {
    const out = goalText({ summary, goals, subgoals, goalId: 'g1', lang: 'ms' });
    expect(out).toContain('✅ Flight — Dibayar ✓ RM 750');
    expect(out).toContain('▫️ Penampan / Lain-lain: RM 0 / RM 500 (0%)');
    expect(out).toContain('🏖️ 10 hari cuti');
  });
});

describe('format helpers', () => {
  it('percent floors and clamps', () => {
    expect(percent(0)).toBe(0);
    expect(percent(0.996)).toBe(99);
    expect(percent(1)).toBe(100);
    expect(percent(1.5)).toBe(100);
    expect(percent(NaN)).toBe(0);
  });
  it('emojiBar', () => {
    expect(emojiBar(0.4)).toBe('🟩🟩🟩🟩⬜⬜⬜⬜⬜⬜');
    expect(emojiBar(0.99)).toBe('🟩🟩🟩🟩🟩🟩🟩🟩🟩⬜');
    expect(emojiBar(1)).toBe('🟩'.repeat(10));
  });
  it('formatDate', () => {
    expect(formatDate(new Date(2026, 7, 3), 'en')).toBe('3 Aug 2026');
    expect(formatDate(new Date(2026, 7, 3), 'ms')).toBe('3 Ogo 2026');
  });
  it('truncate with ellipsis, never splitting emoji', () => {
    const measure = (s: string) => Array.from(s).length * 10;
    expect(truncate('Short', 100, measure)).toBe('Short');
    expect(truncate('A very long goal name', 80, measure)).toBe('A very…');
    expect(measure(truncate('A very long goal name', 80, measure))).toBeLessThanOrEqual(80);
    expect(truncate('🏠🏠🏠🏠🏠', 30, measure)).toBe('🏠🏠…');
  });
  it('shareFilename', () => {
    const d = new Date(2026, 10, 29);
    expect(shareFilename(d)).toBe('bucketlist-2026-11-29.png');
    expect(shareFilename(d, 'Japan Trip!')).toBe('bucketlist-japan-trip-2026-11-29.png');
    expect(shareFilename(d, '🕋')).toBe('bucketlist-2026-11-29.png');
  });
});

describe('layout', () => {
  it('summary height grows with goals and optional lines', () => {
    const a = summaryLayout(1, false, false);
    const b = summaryLayout(3, false, false);
    expect(b.height - a.height).toBe(2 * (SUM_ROW_H + GAP));
    expect(summaryLayout(1, true, true).height).toBeGreaterThan(a.height);
    expect(a.rowsY[0]).toBeGreaterThan(a.statsY + a.statsH);
    expect(b.footerY).toBeGreaterThan(b.rowsY[2] + SUM_ROW_H);
    expect(a.width).toBe(1080);
  });
  it('goal layout', () => {
    expect(goalLayout(0).headingY).toBeNull();
    const g = goalLayout(3);
    expect(g.linesY).toHaveLength(3);
    expect(g.height).toBeGreaterThan(goalLayout(2).height);
  });
  it('barFillWidth', () => {
    expect(barFillWidth(0, 100)).toBe(0);
    expect(barFillWidth(0.01, 100)).toBe(8);
    expect(barFillWidth(0.5, 100)).toBe(50);
    expect(barFillWidth(2, 100)).toBe(100);
  });
});

describe('shareOrDownload', () => {
  const blob = new Blob(['x'], { type: 'image/png' });

  it('shares when files are shareable', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { canShare: () => true, share });
    expect(await shareOrDownload(blob, 'a.png', 'hi')).toBe('shared');
    expect(share.mock.calls[0][0].text).toBe('hi');
    expect(share.mock.calls[0][0].files[0].name).toBe('a.png');
  });

  it('returns cancelled on AbortError', async () => {
    const err = Object.assign(new Error('abort'), { name: 'AbortError' });
    vi.stubGlobal('navigator', { canShare: () => true, share: vi.fn().mockRejectedValue(err) });
    expect(await shareOrDownload(blob, 'a.png')).toBe('cancelled');
  });

  it('downloads when sharing is unsupported', async () => {
    const click = vi.fn();
    const a = { click, remove: vi.fn(), style: {} as Record<string, string> } as Record<string, unknown>;
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', { createElement: () => a, body: { appendChild: vi.fn() } });
    const createObjectURL = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    expect(await shareOrDownload(blob, 'b.png')).toBe('downloaded');
    expect(createObjectURL).toHaveBeenCalled();
    expect(a.download).toBe('b.png');
    expect(click).toHaveBeenCalled();
  });
});
