import { describe, expect, it } from 'vitest';
import { moveOrder, movePriority, nextPriority, normalizePriorities } from './priority';
import type { Goal, Subgoal } from '../types';

let seq = 0;
const ts = () => new Date(Date.UTC(2026, 0, 1) + seq++ * 1000).toISOString();
function goal(id: string, priority: number, p: Partial<Goal> = {}): Goal {
  const t = ts();
  return {
    id, createdAt: t, updatedAt: t, name: id, emoji: '*', color: '#000', priority,
    leaveDays: 0, buffer: 0, notes: '', status: 'active', ...p,
  };
}
function sub(id: string, goalId: string, order: number, p: Partial<Subgoal> = {}): Subgoal {
  const t = ts();
  return { id, createdAt: t, updatedAt: t, goalId, name: id, budget: 100, order, notes: '', paid: false, ...p };
}

const apply = (goals: Goal[], changes: { id: string; priority: number }[]) =>
  goals.map((g) => ({ ...g, priority: changes.find((c) => c.id === g.id)?.priority ?? g.priority }));
const order = (goals: Goal[]) =>
  goals.filter((g) => !g.deleted && g.status === 'active').sort((a, b) => a.priority - b.priority).map((g) => g.id);

describe('movePriority', () => {
  const gs = () => [goal('a', 1), goal('b', 2), goal('c', 3), goal('d', 4)];

  it('moves a goal up and renumbers', () => {
    const goals = gs();
    const changes = movePriority(goals, 'd', 2);
    expect(changes).toEqual([{ id: 'd', priority: 2 }, { id: 'b', priority: 3 }, { id: 'c', priority: 4 }]);
    expect(order(apply(goals, changes))).toEqual(['a', 'd', 'b', 'c']);
  });

  it('moves a goal down', () => {
    const goals = gs();
    const changes = movePriority(goals, 'a', 3);
    expect(order(apply(goals, changes))).toEqual(['b', 'c', 'a', 'd']);
    expect(changes.map((c) => c.id).sort()).toEqual(['a', 'b', 'c']);
  });

  it('clamps to 1..n', () => {
    const goals = gs();
    expect(order(apply(goals, movePriority(goals, 'c', 0)))).toEqual(['c', 'a', 'b', 'd']);
    expect(order(apply(goals, movePriority(goals, 'b', 99)))).toEqual(['a', 'c', 'd', 'b']);
  });

  it('no-op returns no changes', () => {
    expect(movePriority(gs(), 'b', 2)).toEqual([]);
  });

  it('ignores deleted and achieved goals, and closes gaps', () => {
    const goals = [
      goal('a', 1), goal('x', 2, { deleted: true }), goal('b', 5),
      goal('y', 3, { status: 'achieved' }), goal('c', 7),
    ];
    expect(movePriority(goals, 'c', 1)).toEqual([{ id: 'c', priority: 1 }, { id: 'a', priority: 2 }, { id: 'b', priority: 3 }]);
  });

  it('unknown id just normalizes', () => {
    expect(movePriority([goal('a', 2), goal('b', 5)], 'zzz', 1)).toEqual([{ id: 'a', priority: 1 }, { id: 'b', priority: 2 }]);
  });
});

describe('normalizePriorities', () => {
  it('renumbers to 1..n keeping order', () => {
    const goals = [goal('c', 9), goal('a', 2), goal('b', 4), goal('gone', 1, { deleted: true }), goal('done', 3, { status: 'achieved' })];
    expect(normalizePriorities(goals)).toEqual([{ id: 'a', priority: 1 }, { id: 'b', priority: 2 }, { id: 'c', priority: 3 }]);
  });

  it('already normalized -> no changes', () => {
    expect(normalizePriorities([goal('a', 1), goal('b', 2)])).toEqual([]);
  });

  it('ties broken by createdAt', () => {
    const goals = [goal('late', 1, { createdAt: '2026-02-01T00:00:00.000Z' }), goal('early', 1, { createdAt: '2026-01-01T00:00:00.000Z' })];
    expect(normalizePriorities(goals)).toEqual([{ id: 'late', priority: 2 }]);
  });
});

describe('nextPriority', () => {
  it('is number of active goals + 1', () => {
    expect(nextPriority([])).toBe(1);
    expect(nextPriority([goal('a', 1), goal('b', 2), goal('x', 3, { deleted: true }), goal('y', 1, { status: 'achieved' })])).toBe(3);
  });
});

describe('moveOrder', () => {
  const subs = () => [sub('s0', 'g', 0), sub('s1', 'g', 1), sub('s2', 'g', 2), sub('other', 'h', 0)];

  it('moves a subgoal and renumbers 0..n-1', () => {
    expect(moveOrder(subs(), 's2', 0)).toEqual([{ id: 's2', order: 0 }, { id: 's0', order: 1 }, { id: 's1', order: 2 }]);
    expect(moveOrder(subs(), 's0', 1)).toEqual([{ id: 's1', order: 0 }, { id: 's0', order: 1 }]);
  });

  it('clamps index and only touches the same goal', () => {
    expect(moveOrder(subs(), 's0', 50)).toEqual([{ id: 's1', order: 0 }, { id: 's2', order: 1 }, { id: 's0', order: 2 }]);
    expect(moveOrder(subs(), 's1', -3)).toEqual([{ id: 's1', order: 0 }, { id: 's0', order: 1 }]);
  });

  it('no-op returns no changes; gaps closed; deleted ignored', () => {
    expect(moveOrder(subs(), 's1', 1)).toEqual([]);
    const gappy = [sub('a', 'g', 0), sub('dead', 'g', 1, { deleted: true }), sub('b', 'g', 5)];
    expect(moveOrder(gappy, 'a', 0)).toEqual([{ id: 'b', order: 1 }]);
  });
});
