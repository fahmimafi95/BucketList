// Pure helpers shared by the text and canvas renderers (unit-testable in node).
import type { Goal, Language, Subgoal } from '../types';
import { strings } from './strings';

/** "29 Nov 2026" (month names per language). */
export function formatDate(d: Date, lang: Language): string {
  return `${d.getDate()} ${strings(lang).months[d.getMonth()]} ${d.getFullYear()}`;
}

/** Whole percent, floored so 99.6% never reads as 100% unless actually complete. */
export function percent(progress: number): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  if (progress >= 1) return 100;
  return Math.min(99, Math.floor(progress * 100));
}

/** Emoji bar like "🟩🟩🟩🟩⬜⬜⬜⬜⬜⬜". */
export function emojiBar(progress: number, cells = 10): string {
  const p = percent(progress);
  const filled = p >= 100 ? cells : Math.floor((p / 100) * cells);
  return '🟩'.repeat(filled) + '⬜'.repeat(cells - filled);
}

export interface GoalInfo {
  name: string;
  emoji: string;
  color: string;
  leaveDays: number;
  priority: number;
}

export const FALLBACK_COLOR = '#0f766e';

export function goalInfo(goals: Goal[], goalId: string, index: number): GoalInfo {
  const g = goals.find((x) => x.id === goalId);
  return {
    name: g?.name ?? '?',
    emoji: g?.emoji || '🎯',
    color: g?.color || FALLBACK_COLOR,
    leaveDays: g?.leaveDays ?? 0,
    priority: g?.priority ?? index + 1,
  };
}

export function subgoalName(subgoals: Subgoal[], subgoalId: string): string {
  return subgoals.find((s) => s.id === subgoalId)?.name ?? '?';
}

/**
 * Truncate `text` with an ellipsis so `measure(result) <= maxWidth`.
 * Works on code points so emoji / surrogate pairs are never split.
 */
export function truncate(text: string, maxWidth: number, measure: (s: string) => number): string {
  if (measure(text) <= maxWidth) return text;
  const chars = Array.from(text);
  const cut = (n: number) => chars.slice(0, n).join('').trimEnd() + '…';
  let lo = 0;
  let hi = chars.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(cut(mid)) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return cut(lo);
}

/** Suggested filename: "bucketlist-2026-11-29.png" or "bucketlist-house-2026-11-29.png". */
export function shareFilename(d: Date, slug?: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const s = (slug ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return s ? `bucketlist-${s}-${date}.png` : `bucketlist-${date}.png`;
}
