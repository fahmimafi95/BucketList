import type { Goal, Subgoal } from '../types';

// Priority / order helpers. See src/engine/README.md.

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const activeSorted = (goals: Goal[]) =>
  goals
    .filter((g) => !g.deleted && g.status === 'active')
    .sort((a, b) => a.priority - b.priority || cmpStr(a.createdAt, b.createdAt));

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function diffPriorities(ordered: Goal[]): { id: string; priority: number }[] {
  const out: { id: string; priority: number }[] = [];
  ordered.forEach((g, i) => {
    if (g.priority !== i + 1) out.push({ id: g.id, priority: i + 1 });
  });
  return out;
}

/** Move `goalId` to `newPriority` (clamped to 1..n) among active goals and renumber 1..n. Returns changed goals. */
export function movePriority(goals: Goal[], goalId: string, newPriority: number): { id: string; priority: number }[] {
  const ordered = activeSorted(goals);
  const idx = ordered.findIndex((g) => g.id === goalId);
  if (idx < 0) return diffPriorities(ordered);
  const [goal] = ordered.splice(idx, 1);
  const target = clamp(Math.round(newPriority), 1, ordered.length + 1);
  ordered.splice(target - 1, 0, goal);
  return diffPriorities(ordered);
}

/** Renumber active goals to 1..n keeping their current order. Returns changed goals. */
export function normalizePriorities(goals: Goal[]): { id: string; priority: number }[] {
  return diffPriorities(activeSorted(goals));
}

/** Priority for a newly added (or restored) goal: number of active goals + 1. */
export function nextPriority(goals: Goal[]): number {
  return goals.filter((g) => !g.deleted && g.status === 'active').length + 1;
}

/** Move a subgoal to `newIndex` (0-based, clamped) within its goal and renumber 0..n-1. Returns changed subgoals. */
export function moveOrder(subgoals: Subgoal[], subgoalId: string, newIndex: number): { id: string; order: number }[] {
  const target0 = subgoals.find((s) => s.id === subgoalId);
  const ordered = subgoals
    .filter((s) => !s.deleted && (!target0 || s.goalId === target0.goalId))
    .sort((a, b) => a.order - b.order || cmpStr(a.createdAt, b.createdAt));
  const idx = ordered.findIndex((s) => s.id === subgoalId);
  if (idx >= 0) {
    const [sub] = ordered.splice(idx, 1);
    ordered.splice(clamp(Math.round(newIndex), 0, ordered.length), 0, sub);
  }
  const out: { id: string; order: number }[] = [];
  ordered.forEach((s, i) => {
    if (s.order !== i) out.push({ id: s.id, order: i });
  });
  return out;
}
