import type { Goal, PoolEntry, Subgoal } from '../types';
import type { GoalAllocation, SubgoalAllocation, Summary } from './types';

// Pure waterfall engine. See src/engine/README.md for the rules. All money in sen.

const byDateThenCreated = (a: PoolEntry, b: PoolEntry) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;

/** Replays the (non-deleted) entries in chronological order; returns final balance and outstanding "to recover". */
function replay(entries: PoolEntry[]): { balance: number; toRecover: number } {
  const sorted = entries.filter((e) => !e.deleted).sort(byDateThenCreated);
  let balance = 0;
  let outstanding = 0;
  for (const e of sorted) {
    switch (e.type) {
      case 'deposit':
        balance += e.amount;
        outstanding = Math.max(0, outstanding - e.amount);
        break;
      case 'withdrawal':
        balance -= e.amount;
        break;
      case 'payment':
        balance -= e.amount;
        outstanding += e.shortfall ?? 0;
        break;
      case 'adjust': {
        const increase = e.amount - balance;
        if (increase > 0) outstanding = Math.max(0, outstanding - increase);
        balance = e.amount;
        break;
      }
    }
  }
  return { balance, toRecover: outstanding };
}

export function computeBalance(entries: PoolEntry[]): number {
  return replay(entries).balance;
}

const cmp = (a: number, b: number) => a - b;
const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function computeSummary(goals: Goal[], subgoals: Subgoal[], entries: PoolEntry[]): Summary {
  const { balance, toRecover } = replay(entries);
  let available = Math.max(0, balance);

  const active = goals
    .filter((g) => !g.deleted && g.status === 'active')
    .sort((a, b) => cmp(a.priority, b.priority) || cmpStr(a.createdAt, b.createdAt));

  const subsByGoal = new Map<string, Subgoal[]>();
  for (const s of subgoals) {
    if (s.deleted) continue;
    const list = subsByGoal.get(s.goalId);
    if (list) list.push(s);
    else subsByGoal.set(s.goalId, [s]);
  }

  const goalAllocs: GoalAllocation[] = active.map((g) => {
    const subs = (subsByGoal.get(g.id) ?? []).sort((a, b) => cmp(a.order, b.order) || cmpStr(a.createdAt, b.createdAt));
    let budget = 0;
    let saved = 0;
    const lines: SubgoalAllocation[] = subs.map((s) => {
      if (s.paid) {
        const lineBudget = s.actualCost ?? s.budget;
        budget += lineBudget;
        saved += lineBudget;
        return { subgoalId: s.id, budget: lineBudget, allocated: 0, paid: true, actualCost: s.actualCost, progress: 1 };
      }
      const allocated = Math.min(available, s.budget);
      available -= allocated;
      budget += s.budget;
      saved += allocated;
      return { subgoalId: s.id, budget: s.budget, allocated, paid: false, progress: s.budget ? allocated / s.budget : 1 };
    });
    const bufferAllocated = Math.min(available, g.buffer);
    available -= bufferAllocated;
    budget += g.buffer;
    saved += bufferAllocated;
    return {
      goalId: g.id,
      budget,
      saved,
      remaining: Math.max(0, budget - saved),
      progress: budget ? Math.min(1, saved / budget) : 1,
      bufferBudget: g.buffer,
      bufferAllocated,
      subgoals: lines,
      readyToAchieve: budget > 0 && lines.every((l) => l.paid) && bufferAllocated === g.buffer,
    };
  });

  return {
    balance,
    toRecover,
    activeBudgetTotal: goalAllocs.reduce((s, g) => s + g.budget, 0),
    activeSavedTotal: goalAllocs.reduce((s, g) => s + g.saved, 0),
    unallocated: available,
    leaveDaysTotal: active.reduce((s, g) => s + g.leaveDays, 0),
    goals: goalAllocs,
  };
}
