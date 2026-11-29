import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import * as A from './actions';
import { computeSummary } from './engine/waterfall';

const RM = (n: number) => Math.round(n * 100);

// Explicit, increasing dates so entry replay order never depends on same-millisecond createdAt ties.
let day = 0;
const nextDate = () => {
  const d = new Date(Date.UTC(2026, 0, 1) + day++ * 86400000);
  return d.toISOString().slice(0, 10);
};

const goalInput = (name: string, p: Partial<A.GoalInput> = {}): A.GoalInput => ({
  name, emoji: '*', color: '#000', leaveDays: 0, buffer: 0, notes: '', ...p,
});

async function summary() {
  const alive = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);
  const [g, s, e] = await Promise.all([db.goals.toArray(), db.subgoals.toArray(), db.entries.toArray()]);
  return computeSummary(alive(g), alive(s), alive(e));
}
const goalAlloc = async (id: string) => (await summary()).goals.find((g) => g.goalId === id)!;
const priorities = async () =>
  Object.fromEntries((await db.goals.toArray()).filter((g) => !g.deleted && g.status === 'active').map((g) => [g.name, g.priority]));

const deposit = (rm: number) => A.addEntry('deposit', RM(rm), nextDate());

beforeEach(async () => {
  await Promise.all([db.goals.clear(), db.subgoals.clear(), db.entries.clear(), db.settings.clear()]);
});

describe('goals and priorities', () => {
  it('addGoal assigns priorities 1..n', async () => {
    await A.addGoal(goalInput('a'));
    await A.addGoal(goalInput('b'));
    await A.addGoal(goalInput('c'));
    expect(await priorities()).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('setGoalPriority renumbers the others', async () => {
    await A.addGoal(goalInput('a'));
    await A.addGoal(goalInput('b'));
    const c = await A.addGoal(goalInput('c'));
    await A.setGoalPriority(c, 1);
    expect(await priorities()).toEqual({ c: 1, a: 2, b: 3 });
    await A.setGoalPriority(c, 10);
    expect(await priorities()).toEqual({ a: 1, b: 2, c: 3 });
  });

  it('deleteGoal soft-deletes goal + subgoals and renumbers', async () => {
    await A.addGoal(goalInput('a'));
    const b = await A.addGoal(goalInput('b'));
    await A.addGoal(goalInput('c'));
    const s = await A.addSubgoal(b, { name: 'x', budget: RM(10), notes: '' });
    await A.deleteGoal(b);
    expect(await priorities()).toEqual({ a: 1, c: 2 });
    expect((await db.goals.get(b))?.deleted).toBe(true);
    expect((await db.subgoals.get(s))?.deleted).toBe(true);
    // a new goal goes to the end without a gap
    await A.addGoal(goalInput('d'));
    expect(await priorities()).toEqual({ a: 1, c: 2, d: 3 });
  });

  it('addSubgoal assigns increasing order and moveSubgoal reorders', async () => {
    const g = await A.addGoal(goalInput('g'));
    const s0 = await A.addSubgoal(g, { name: 's0', budget: RM(1), notes: '' });
    const s1 = await A.addSubgoal(g, { name: 's1', budget: RM(1), notes: '' });
    const s2 = await A.addSubgoal(g, { name: 's2', budget: RM(1), notes: '' });
    expect((await db.subgoals.bulkGet([s0, s1, s2])).map((s) => s!.order)).toEqual([0, 1, 2]);
    await A.moveSubgoal(s2, 0);
    expect((await goalAlloc(g)).subgoals.map((s) => s.subgoalId)).toEqual([s2, s0, s1]);
  });
});

describe('pool entries', () => {
  it('deposits, withdrawals and adjust drive the balance', async () => {
    await deposit(1000);
    await A.addEntry('withdrawal', RM(250), nextDate());
    expect((await summary()).balance).toBe(RM(750));
    await A.addEntry('adjust', RM(2000), nextDate());
    expect((await summary()).balance).toBe(RM(2000));
    await deposit(5);
    expect((await summary()).balance).toBe(RM(2005));
  });

  it('updateEntry and deleteEntry recalculate', async () => {
    await deposit(100);
    const e = (await db.entries.toArray())[0];
    await A.updateEntry(e.id, { amount: RM(300) });
    expect((await summary()).balance).toBe(RM(300));
    await A.deleteEntry(e.id);
    expect((await summary()).balance).toBe(0);
  });
});

/** Goal with s1 (800), s2 (500), buffer 200. */
async function setup(depositRm: number) {
  const g = await A.addGoal(goalInput('trip', { buffer: RM(200) }));
  const s1 = await A.addSubgoal(g, { name: 's1', budget: RM(800), notes: '' });
  const s2 = await A.addSubgoal(g, { name: 's2', budget: RM(500), notes: '' });
  if (depositRm) await deposit(depositRm);
  return { g, s1, s2 };
}

async function snapshot(g: string) {
  const s = await summary();
  const subs = (await db.subgoals.toArray()).filter((x) => !x.deleted).map((x) => ({ id: x.id, budget: x.budget, paid: x.paid }));
  return { summary: s, buffer: (await db.goals.get(g))!.buffer, subs };
}

describe('paySubgoal - under budget', () => {
  it('leftover to another subgoal; unpay reverses', async () => {
    const { g, s1, s2 } = await setup(1500);
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(750), date: nextDate(), under: { kind: 'subgoal', subgoalId: s2 } });
    const sub1 = (await db.subgoals.get(s1))!;
    expect(sub1).toMatchObject({ paid: true, actualCost: RM(750), budget: RM(750), originalBudget: RM(800) });
    expect((await db.subgoals.get(s2))!.budget).toBe(RM(550));
    const s = await summary();
    expect(s.balance).toBe(RM(750));
    expect(s.toRecover).toBe(0);
    const ga = s.goals[0];
    expect(ga.budget).toBe(RM(750 + 550 + 200));
    expect(ga.subgoals[1].allocated).toBe(RM(550));
    expect(ga.bufferAllocated).toBe(RM(200));
    const pay = (await db.entries.toArray()).find((e) => e.type === 'payment')!;
    expect(pay).toMatchObject({ amount: RM(750), shortfall: 0, transferTo: { kind: 'subgoal', subgoalId: s2, amount: RM(50) } });

    await A.unpaySubgoal(s1);
    expect(await snapshot(g)).toEqual(before);
    expect((await db.subgoals.get(s1))!.originalBudget).toBeUndefined();
    expect((await db.subgoals.get(s1))!.actualCost).toBeUndefined();
  });

  it('leftover to buffer; unpay reverses', async () => {
    const { g, s1 } = await setup(1500);
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(750), date: nextDate(), under: { kind: 'buffer' } });
    expect((await db.goals.get(g))!.buffer).toBe(RM(250));
    const ga = await goalAlloc(g);
    expect(ga.budget).toBe(RM(750 + 500 + 250));
    expect(ga.bufferBudget).toBe(RM(250));
    await A.unpaySubgoal(s1);
    expect(await snapshot(g)).toEqual(before);
  });

  it('release: goal budget shrinks and the leftover flows down the waterfall; unpay reverses', async () => {
    const { g, s1 } = await setup(1500);
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(750), date: nextDate(), under: { kind: 'release' } });
    const s = await summary();
    expect(s.goals[0].budget).toBe(RM(750 + 500 + 200));
    expect(s.balance).toBe(RM(750));
    // 750 left: s2 500 + buffer 200 + 50 unallocated
    expect(s.unallocated).toBe(RM(50));
    await A.unpaySubgoal(s1);
    expect(await snapshot(g)).toEqual(before);
  });
});

describe('paySubgoal - over budget', () => {
  it("'recover': budget raised, shortfall shows in toRecover, a later deposit reduces it; unpay reverses", async () => {
    const { g, s1 } = await setup(1500);
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(900), date: nextDate(), over: 'recover' });
    expect((await db.subgoals.get(s1))!).toMatchObject({ budget: RM(900), originalBudget: RM(800), actualCost: RM(900) });
    let s = await summary();
    expect(s.toRecover).toBe(RM(100));
    expect(s.balance).toBe(RM(600));
    await deposit(60);
    s = await summary();
    expect(s.toRecover).toBe(RM(40));
    await deposit(1000);
    expect((await summary()).toRecover).toBe(0);

    await A.unpaySubgoal(s1);
    expect((await db.subgoals.get(s1))!.budget).toBe(RM(800));
    expect((await summary()).toRecover).toBe(0);
    expect((await summary()).balance).toBe(RM(1500 + 60 + 1000));
    expect((await snapshot(g)).subs).toEqual(before.subs);
  });

  it('over budget defaults to recover when `over` omitted', async () => {
    const { s1 } = await setup(1500);
    await A.paySubgoal(s1, { actualCost: RM(900), date: nextDate() });
    expect((await summary()).toRecover).toBe(RM(100));
  });

  it("'buffer': overspend absorbed by the buffer, no toRecover; unpay restores the buffer", async () => {
    const { g, s1 } = await setup(1500);
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(900), date: nextDate(), over: 'buffer' });
    expect((await db.goals.get(g))!.buffer).toBe(RM(100));
    const s = await summary();
    expect(s.toRecover).toBe(0);
    expect(s.balance).toBe(RM(600));
    expect(s.goals[0].budget).toBe(RM(900 + 500 + 100));
    expect(s.goals[0].subgoals[1].allocated).toBe(RM(500));
    expect(s.goals[0].bufferAllocated).toBe(RM(100));
    const pay = (await db.entries.toArray()).find((e) => e.type === 'payment')!;
    expect(pay).toMatchObject({ shortfall: 0, bufferAbsorbed: RM(100) });
    await A.unpaySubgoal(s1);
    expect(await snapshot(g)).toEqual(before);
  });

  it("'buffer' with a buffer smaller than the overspend: the rest goes to toRecover", async () => {
    const { g, s1 } = await setup(1500);
    await A.paySubgoal(s1, { actualCost: RM(1100), date: nextDate(), over: 'buffer' });
    expect((await db.goals.get(g))!.buffer).toBe(0);
    expect((await summary()).toRecover).toBe(RM(100));
  });
});

describe('paySubgoal - before fully funded', () => {
  it('shortfall = unfunded part; preview reports it and a negative balance', async () => {
    const { g, s1 } = await setup(300);
    const preview = await A.previewPayment(s1, RM(800));
    expect(preview).toMatchObject({ allocated: RM(300), unfunded: RM(500), difference: 0, balanceAfter: RM(-500) });
    const before = await snapshot(g);
    await A.paySubgoal(s1, { actualCost: RM(800), date: nextDate() });
    let s = await summary();
    expect(s.balance).toBe(RM(-500));
    expect(s.toRecover).toBe(RM(500));
    expect(s.goals[0].saved).toBe(RM(800));
    await deposit(200);
    s = await summary();
    expect(s.toRecover).toBe(RM(300));
    await A.unpaySubgoal(s1);
    s = await summary();
    expect(s.toRecover).toBe(0);
    expect(s.balance).toBe(RM(500));
    expect((await snapshot(g)).subs).toEqual(before.subs);
  });

  it('under budget and partially funded: shortfall is the unfunded part of the actual cost', async () => {
    const { s1 } = await setup(300);
    await A.paySubgoal(s1, { actualCost: RM(750), date: nextDate(), under: { kind: 'release' } });
    expect((await summary()).toRecover).toBe(RM(450));
  });

  it('deleting a payment entry unpays the subgoal', async () => {
    const { s1 } = await setup(1500);
    await A.paySubgoal(s1, { actualCost: RM(800), date: nextDate() });
    const pay = (await db.entries.toArray()).find((e) => e.type === 'payment')!;
    await A.deleteEntry(pay.id);
    expect((await db.subgoals.get(s1))!.paid).toBe(false);
    expect((await summary()).balance).toBe(RM(1500));
  });
});

describe('achieve / restore', () => {
  async function readyGoal() {
    const a = await A.addGoal(goalInput('a', { buffer: RM(100) }));
    const b = await A.addGoal(goalInput('b'));
    const c = await A.addGoal(goalInput('c'));
    const s = await A.addSubgoal(a, { name: 'x', budget: RM(400), notes: '' });
    await A.addSubgoal(c, { name: 'y', budget: RM(1000), notes: '' });
    await deposit(500);
    await A.paySubgoal(s, { actualCost: RM(400), date: nextDate() });
    expect((await goalAlloc(a)).readyToAchieve).toBe(true);
    return { a, b, c };
  }

  it("'spend' records the buffer as a payment and normalizes priorities", async () => {
    const { a } = await readyGoal();
    await A.achieveGoal(a, 'spend', nextDate());
    const goal = (await db.goals.get(a))!;
    expect(goal.status).toBe('achieved');
    expect(goal.achievedAt).toBeTruthy();
    expect(await priorities()).toEqual({ b: 1, c: 2 });
    const s = await summary();
    expect(s.goals.map((x) => x.goalId)).not.toContain(a);
    expect(s.balance).toBe(0);
    expect(s.toRecover).toBe(0);
    const bufPay = (await db.entries.toArray()).find((e) => e.isBufferPayment)!;
    expect(bufPay).toMatchObject({ type: 'payment', amount: RM(100), goalId: a, shortfall: 0 });
  });

  it("'release' returns the buffer to the pool", async () => {
    const { a, c } = await readyGoal();
    await A.achieveGoal(a, 'release', nextDate());
    expect(await priorities()).toEqual({ b: 1, c: 2 });
    expect((await db.entries.toArray()).some((e) => e.isBufferPayment)).toBe(false);
    const s = await summary();
    expect(s.balance).toBe(RM(100));
    expect((await goalAlloc(c)).saved).toBe(RM(100));
  });

  it('restoreGoal brings it back at the lowest priority and removes the buffer payment', async () => {
    const { a } = await readyGoal();
    await A.achieveGoal(a, 'spend', nextDate());
    await A.restoreGoal(a);
    const goal = (await db.goals.get(a))!;
    expect(goal.status).toBe('active');
    expect(goal.achievedAt).toBeUndefined();
    expect(await priorities()).toEqual({ b: 1, c: 2, a: 3 });
    expect((await db.entries.toArray()).filter((e) => e.isBufferPayment && !e.deleted)).toHaveLength(0);
    const s = await summary();
    expect(s.balance).toBe(RM(100));
    // a is last now: b has no budget, c (1000) takes the 100 first, so a's buffer is unfunded
    expect((await goalAlloc(a)).bufferAllocated).toBe(0);
  });
});

describe('backup', () => {
  it('export / import round-trip', async () => {
    const { s1 } = await setup(1500);
    await A.paySubgoal(s1, { actualCost: RM(900), date: nextDate() });
    await A.saveSettings({ language: 'ms', theme: 'dark' });
    const g2 = await A.addGoal(goalInput('gone'));
    await A.deleteGoal(g2);

    const backup = JSON.parse(JSON.stringify(await A.exportBackup()));
    const before = await summary();
    await Promise.all([db.goals.clear(), db.subgoals.clear(), db.entries.clear(), db.settings.clear()]);
    await A.addGoal(goalInput('junk')); // import must replace, not merge
    await A.importBackup(backup);

    expect(await summary()).toEqual(before);
    const again = await A.exportBackup();
    // Restore wins over the cloud: every restored record gets a fresh updatedAt…
    const strip = <T extends { updatedAt: string }>(xs: T[]) => xs.map(({ updatedAt: _u, ...rest }) => rest);
    const live = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted || backup.goals.concat(backup.subgoals, backup.entries).some((b: { id: string }) => b.id === (x as unknown as { id: string }).id));
    expect(strip(live(again.goals))).toEqual(strip(backup.goals));
    expect(strip(again.subgoals)).toEqual(strip(backup.subgoals));
    expect(strip(again.entries)).toEqual(strip(backup.entries));
    for (const r of [...again.goals, ...again.subgoals, ...again.entries]) {
      expect(r.updatedAt > backup.exportedAt).toBe(true);
    }
    // …and the 'junk' goal that was on the device but not in the backup becomes a tombstone.
    const junk = again.goals.find((g) => g.name === 'junk');
    expect(junk?.deleted).toBe(true);
    expect(again.settings).toMatchObject({ language: 'ms', theme: 'dark' });
  });

  it('rejects non-backup data', async () => {
    await expect(A.importBackup({ foo: 1 })).rejects.toThrow();
    await expect(A.importBackup(null)).rejects.toThrow();
  });
});
