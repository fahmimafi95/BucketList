import { describe, expect, it } from 'vitest';
import { computeBalance, computeSummary } from './waterfall';
import type { Goal, PoolEntry, Subgoal } from '../types';

// ---- factories ----
let seq = 0;
const ts = () => new Date(Date.UTC(2026, 0, 1) + seq++ * 1000).toISOString();
const RM = (n: number) => Math.round(n * 100);

function goal(id: string, priority: number, p: Partial<Goal> = {}): Goal {
  const t = ts();
  return {
    id, createdAt: t, updatedAt: t, name: id, emoji: '*', color: '#000', priority,
    leaveDays: 0, buffer: 0, notes: '', status: 'active', ...p,
  };
}
function sub(id: string, goalId: string, order: number, budget: number, p: Partial<Subgoal> = {}): Subgoal {
  const t = ts();
  return { id, createdAt: t, updatedAt: t, goalId, name: id, budget, order, notes: '', paid: false, ...p };
}
function entry(type: PoolEntry['type'], amount: number, date = '2026-01-01', p: Partial<PoolEntry> = {}): PoolEntry {
  const t = ts();
  return { id: `e${seq}`, createdAt: t, updatedAt: t, type, amount, date, note: '', ...p };
}

describe('computeBalance', () => {
  it('sums deposits, withdrawals and payments', () => {
    expect(computeBalance([
      entry('deposit', RM(1000)), entry('withdrawal', RM(200)), entry('payment', RM(150)),
    ])).toBe(RM(650));
  });

  it('empty entries -> 0', () => {
    expect(computeBalance([])).toBe(0);
  });

  it('adjust sets the balance; later entries apply on top', () => {
    expect(computeBalance([
      entry('deposit', RM(1000), '2026-01-01'),
      entry('adjust', RM(300), '2026-01-02'),
      entry('deposit', RM(50), '2026-01-03'),
    ])).toBe(RM(350));
  });

  it('sorts by date then createdAt regardless of array order', () => {
    const a = entry('deposit', RM(100), '2026-01-01');
    const b = entry('adjust', RM(500), '2026-02-01');
    const c = entry('deposit', RM(20), '2026-02-01', { createdAt: '2099-01-01T00:00:00.000Z' }); // same day, created later
    const d = entry('withdrawal', RM(10), '2026-03-01');
    expect(computeBalance([d, c, b, a])).toBe(RM(510));
    // same date: the entry created earlier applies first, so the adjust wins
    const early = entry('deposit', RM(20), '2026-02-01', { createdAt: '2000-01-01T00:00:00.000Z' });
    expect(computeBalance([b, early])).toBe(RM(500));
  });

  it('does not mutate the input array order', () => {
    const later = entry('deposit', RM(1), '2026-05-01');
    const earlier = entry('deposit', RM(1), '2026-01-01');
    const arr = [later, earlier];
    computeBalance(arr);
    expect(arr).toEqual([later, earlier]);
  });

  it('ignores deleted entries', () => {
    expect(computeBalance([entry('deposit', RM(100)), entry('deposit', RM(999), '2026-01-01', { deleted: true })])).toBe(RM(100));
  });

  it('can go negative', () => {
    expect(computeBalance([entry('deposit', RM(100)), entry('payment', RM(300))])).toBe(RM(-200));
  });
});

describe('computeSummary - waterfall', () => {
  it('strict waterfall across 3 goals (pool 30k: house 20k full, newborn 10k/15k, trip 0)', () => {
    const goals = [goal('newborn', 2), goal('house', 1), goal('trip', 3)];
    const subs = [
      sub('h1', 'house', 0, RM(20000)),
      sub('n1', 'newborn', 0, RM(15000)),
      sub('t1', 'trip', 0, RM(3000)),
    ];
    const s = computeSummary(goals, subs, [entry('deposit', RM(30000))]);
    expect(s.balance).toBe(RM(30000));
    expect(s.goals.map((g) => g.goalId)).toEqual(['house', 'newborn', 'trip']);
    const [house, newborn, trip] = s.goals;
    expect(house.saved).toBe(RM(20000));
    expect(house.progress).toBe(1);
    expect(newborn.saved).toBe(RM(10000));
    expect(newborn.remaining).toBe(RM(5000));
    expect(newborn.progress).toBeCloseTo(2 / 3);
    expect(Math.round(newborn.progress * 100)).toBe(67);
    expect(trip.saved).toBe(0);
    expect(trip.progress).toBe(0);
    expect(s.unallocated).toBe(0);
    expect(s.activeBudgetTotal).toBe(RM(38000));
    expect(s.activeSavedTotal).toBe(RM(30000));
  });

  it('priority ties broken by createdAt', () => {
    const a = goal('a', 1, { createdAt: '2026-02-01T00:00:00.000Z' });
    const b = goal('b', 1, { createdAt: '2026-01-01T00:00:00.000Z' });
    const s = computeSummary([a, b], [], []);
    expect(s.goals.map((g) => g.goalId)).toEqual(['b', 'a']);
  });

  it('fills subgoals in order within a goal, buffer last', () => {
    const g = goal('g', 1, { buffer: RM(100) });
    const subs = [sub('s2', 'g', 1, RM(300)), sub('s1', 'g', 0, RM(200)), sub('s3', 'g', 2, RM(400))];
    const ga = computeSummary([g], subs, [entry('deposit', RM(600))]).goals[0];
    expect(ga.subgoals.map((x) => [x.subgoalId, x.allocated])).toEqual([['s1', RM(200)], ['s2', RM(300)], ['s3', RM(100)]]);
    expect(ga.subgoals[2].progress).toBeCloseTo(0.25);
    expect(ga.bufferAllocated).toBe(0);
    expect(ga.bufferBudget).toBe(RM(100));
    expect(ga.budget).toBe(RM(1000));

    const full = computeSummary([g], subs, [entry('deposit', RM(950))]).goals[0];
    expect(full.subgoals.every((x) => x.progress === 1)).toBe(true);
    expect(full.bufferAllocated).toBe(RM(50));
  });

  it('buffer of a higher-priority goal is filled before the next goal', () => {
    const s = computeSummary(
      [goal('a', 1, { buffer: RM(100) }), goal('b', 2)],
      [sub('a1', 'a', 0, RM(100)), sub('b1', 'b', 0, RM(100))],
      [entry('deposit', RM(250))],
    );
    expect(s.goals[0].bufferAllocated).toBe(RM(100));
    expect(s.goals[1].saved).toBe(RM(50));
  });

  it('subgoal order ties broken by createdAt', () => {
    const g = goal('g', 1);
    const late = sub('late', 'g', 0, RM(100), { createdAt: '2026-05-01T00:00:00.000Z' });
    const early = sub('early', 'g', 0, RM(100), { createdAt: '2026-04-01T00:00:00.000Z' });
    const ga = computeSummary([g], [late, early], [entry('deposit', RM(100))]).goals[0];
    expect(ga.subgoals.map((x) => [x.subgoalId, x.allocated])).toEqual([['early', RM(100)], ['late', 0]]);
  });

  it('paid lines count actualCost in saved, use actualCost as budget, and need no funding', () => {
    const g = goal('g', 1, { buffer: RM(50) });
    const subs = [
      sub('paid', 'g', 0, RM(800), { paid: true, actualCost: RM(750) }),
      sub('open', 'g', 1, RM(200)),
    ];
    const ga = computeSummary([g], subs, [entry('deposit', RM(100))]).goals[0];
    expect(ga.subgoals[0]).toMatchObject({ budget: RM(750), allocated: 0, paid: true, actualCost: RM(750), progress: 1 });
    expect(ga.subgoals[1].allocated).toBe(RM(100));
    expect(ga.budget).toBe(RM(750 + 200 + 50));
    expect(ga.saved).toBe(RM(750 + 100));
  });

  it('paid line without actualCost falls back to budget', () => {
    const ga = computeSummary([goal('g', 1)], [sub('p', 'g', 0, RM(300), { paid: true })], []).goals[0];
    expect(ga.budget).toBe(RM(300));
    expect(ga.saved).toBe(RM(300));
  });

  it('negative balance -> nothing allocated', () => {
    const s = computeSummary(
      [goal('g', 1, { buffer: RM(10) })],
      [sub('s', 'g', 0, RM(100))],
      [entry('deposit', RM(50)), entry('withdrawal', RM(80))],
    );
    expect(s.balance).toBe(RM(-30));
    expect(s.goals[0].saved).toBe(0);
    expect(s.goals[0].bufferAllocated).toBe(0);
    expect(s.goals[0].subgoals[0].allocated).toBe(0);
    expect(s.unallocated).toBe(0);
    expect(s.activeSavedTotal).toBe(0);
  });

  it('unallocated surplus after all goals funded', () => {
    const s = computeSummary(
      [goal('g', 1, { buffer: RM(100) })],
      [sub('s', 'g', 0, RM(400))],
      [entry('deposit', RM(1000))],
    );
    expect(s.goals[0].remaining).toBe(0);
    expect(s.unallocated).toBe(RM(500));
  });

  it('no goals -> everything unallocated', () => {
    const s = computeSummary([], [], [entry('deposit', RM(42))]);
    expect(s.goals).toEqual([]);
    expect(s.unallocated).toBe(RM(42));
    expect(s.activeBudgetTotal).toBe(0);
    expect(s.leaveDaysTotal).toBe(0);
  });

  it('ignores deleted goals/subgoals, achieved goals and orphan subgoals', () => {
    const goals = [
      goal('dead', 1, { deleted: true, leaveDays: 5 }),
      goal('done', 2, { status: 'achieved', achievedAt: '2026-03-01', leaveDays: 3 }),
      goal('live', 3, { leaveDays: 2 }),
    ];
    const subs = [
      sub('d1', 'dead', 0, RM(100)),
      sub('a1', 'done', 0, RM(100)),
      sub('x', 'missing', 0, RM(100)),
      sub('l0', 'live', 0, RM(100), { deleted: true }),
      sub('l1', 'live', 1, RM(100)),
    ];
    const s = computeSummary(goals, subs, [entry('deposit', RM(150))]);
    expect(s.goals.map((g) => g.goalId)).toEqual(['live']);
    expect(s.goals[0].subgoals.map((x) => x.subgoalId)).toEqual(['l1']);
    expect(s.goals[0].saved).toBe(RM(100));
    expect(s.unallocated).toBe(RM(50));
    expect(s.leaveDaysTotal).toBe(2);
    expect(s.activeBudgetTotal).toBe(RM(100));
  });

  it('leaveDaysTotal sums active goals including fractional days', () => {
    const s = computeSummary([goal('a', 1, { leaveDays: 3 }), goal('b', 2, { leaveDays: 0.5 }), goal('c', 3)], [], []);
    expect(s.leaveDaysTotal).toBe(3.5);
  });
});

describe('computeSummary - readyToAchieve', () => {
  it('true when all subgoals paid and buffer fully allocated', () => {
    const g = goal('g', 1, { buffer: RM(100) });
    const subs = [sub('s', 'g', 0, RM(500), { paid: true, actualCost: RM(500) })];
    expect(computeSummary([g], subs, [entry('deposit', RM(100))]).goals[0].readyToAchieve).toBe(true);
    expect(computeSummary([g], subs, [entry('deposit', RM(99))]).goals[0].readyToAchieve).toBe(false);
  });

  it('false while a subgoal is unpaid even if funded', () => {
    const ga = computeSummary([goal('g', 1)], [sub('s', 'g', 0, RM(100))], [entry('deposit', RM(1000))]).goals[0];
    expect(ga.progress).toBe(1);
    expect(ga.readyToAchieve).toBe(false);
  });

  it('true with all paid and zero buffer', () => {
    const ga = computeSummary([goal('g', 1)], [sub('s', 'g', 0, RM(100), { paid: true, actualCost: RM(100) })], []).goals[0];
    expect(ga.readyToAchieve).toBe(true);
  });

  it('goal with 0 budget -> progress 1 but readyToAchieve false', () => {
    const ga = computeSummary([goal('g', 1)], [], []).goals[0];
    expect(ga.budget).toBe(0);
    expect(ga.progress).toBe(1);
    expect(ga.remaining).toBe(0);
    expect(ga.readyToAchieve).toBe(false);
  });

  it('unpaid zero-budget subgoal has progress 1', () => {
    const ga = computeSummary([goal('g', 1)], [sub('s', 'g', 0, 0)], []).goals[0];
    expect(ga.subgoals[0].progress).toBe(1);
  });
});

describe('computeSummary - toRecover', () => {
  it('payment shortfall accumulates and later deposits reduce it', () => {
    const entries = [
      entry('deposit', RM(500), '2026-01-01'),
      entry('payment', RM(900), '2026-01-02', { shortfall: RM(400) }),
    ];
    expect(computeSummary([], [], entries).toRecover).toBe(RM(400));
    entries.push(entry('deposit', RM(150), '2026-01-03'));
    expect(computeSummary([], [], entries).toRecover).toBe(RM(250));
    entries.push(entry('deposit', RM(1000), '2026-01-04'));
    expect(computeSummary([], [], entries).toRecover).toBe(0);
  });

  it('withdrawals do not change toRecover; missing shortfall counts as 0', () => {
    const s = computeSummary([], [], [
      entry('payment', RM(100), '2026-01-01', { shortfall: RM(100) }),
      entry('payment', RM(50), '2026-01-02'),
      entry('withdrawal', RM(10), '2026-01-03'),
    ]);
    expect(s.toRecover).toBe(RM(100));
  });

  it('a deposit dated before the shortfall does not reduce it', () => {
    const s = computeSummary([], [], [
      entry('payment', RM(100), '2026-02-01', { shortfall: RM(100) }),
      entry('deposit', RM(500), '2026-01-01'),
    ]);
    expect(s.toRecover).toBe(RM(100));
  });

  it('adjust upward counts against toRecover; adjust downward does not', () => {
    const base = [
      entry('deposit', RM(1000), '2026-01-01'),
      entry('payment', RM(500), '2026-01-02', { shortfall: RM(300) }), // balance 500, recover 300
    ];
    const up = computeSummary([], [], [...base, entry('adjust', RM(600), '2026-01-03')]);
    expect(up.balance).toBe(RM(600));
    expect(up.toRecover).toBe(RM(200));
    const down = computeSummary([], [], [...base, entry('adjust', RM(100), '2026-01-03')]);
    expect(down.balance).toBe(RM(100));
    expect(down.toRecover).toBe(RM(300));
  });

  it('adjust up from a negative balance counts the full increase', () => {
    const s = computeSummary([], [], [
      entry('payment', RM(500), '2026-01-01', { shortfall: RM(500) }), // balance -500
      entry('adjust', RM(0), '2026-01-02'), // +500
    ]);
    expect(s.balance).toBe(0);
    expect(s.toRecover).toBe(0);
  });

  it('ignores deleted payments', () => {
    const s = computeSummary([], [], [entry('payment', RM(100), '2026-01-01', { shortfall: RM(100), deleted: true })]);
    expect(s.toRecover).toBe(0);
    expect(s.balance).toBe(0);
  });
});
