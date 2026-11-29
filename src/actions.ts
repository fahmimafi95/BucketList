// All writes to the database go through these functions. The UI never writes to `db` directly.
import type { Table } from 'dexie';
import { db, now, today, uuid } from './db';
import { computeSummary } from './engine/waterfall';
import { movePriority, moveOrder, nextPriority, normalizePriorities } from './engine/priority';
import type { EntryType, Goal, PoolEntry, Settings, Subgoal } from './types';

const meta = () => {
  const t = now();
  return { id: uuid(), createdAt: t, updatedAt: t };
};

const alive = <T extends { deleted?: boolean }>(xs: T[]) => xs.filter((x) => !x.deleted);

async function loadAll() {
  const [goals, subgoals, entries] = await Promise.all([
    db.goals.toArray(),
    db.subgoals.toArray(),
    db.entries.toArray(),
  ]);
  return { goals: alive(goals), subgoals: alive(subgoals), entries: alive(entries) };
}

async function applyPriorities(changes: { id: string; priority: number }[]) {
  const t = now();
  await Promise.all(changes.map((c) => db.goals.update(c.id, { priority: c.priority, updatedAt: t })));
}

// ---------- Goals ----------

export type GoalInput = Pick<Goal, 'name' | 'emoji' | 'color' | 'leaveDays' | 'buffer' | 'notes'>;

export async function addGoal(input: GoalInput): Promise<string> {
  return db.transaction('rw', db.goals, async () => {
    const goals = alive(await db.goals.toArray());
    const goal: Goal = { ...meta(), ...input, priority: nextPriority(goals), status: 'active' };
    await db.goals.add(goal);
    return goal.id;
  });
}

export async function updateGoal(id: string, patch: Partial<GoalInput>) {
  await db.goals.update(id, { ...patch, updatedAt: now() });
}

export async function setGoalPriority(id: string, newPriority: number) {
  await db.transaction('rw', db.goals, async () => {
    const goals = alive(await db.goals.toArray());
    await applyPriorities(movePriority(goals, id, newPriority));
  });
}

/** Soft-deletes the goal and its subgoals. Payment entries stay in history (money was really spent). */
export async function deleteGoal(id: string) {
  await db.transaction('rw', db.goals, db.subgoals, async () => {
    const t = now();
    await db.goals.update(id, { deleted: true, updatedAt: t });
    const subs = await db.subgoals.where('goalId').equals(id).toArray();
    await Promise.all(subs.map((s) => db.subgoals.update(s.id, { deleted: true, updatedAt: t })));
    await applyPriorities(normalizePriorities(alive(await db.goals.toArray())));
  });
}

/**
 * Mark a goal achieved. Only call when the engine says `readyToAchieve`.
 * bufferAction 'spend' records the buffer as a payment (money used); 'release' returns it to the pool.
 */
export async function achieveGoal(id: string, bufferAction: 'spend' | 'release', date = today()) {
  await db.transaction('rw', db.goals, db.entries, async () => {
    const goal = await db.goals.get(id);
    if (!goal) return;
    if (bufferAction === 'spend' && goal.buffer > 0) {
      await db.entries.add({
        ...meta(), type: 'payment', amount: goal.buffer, date, note: `${goal.emoji} ${goal.name} — Buffer`,
        goalId: id, isBufferPayment: true, shortfall: 0,
      });
    }
    await db.goals.update(id, { status: 'achieved', achievedAt: date, updatedAt: now() });
    await applyPriorities(normalizePriorities(alive(await db.goals.toArray())));
  });
}

/** Move an achieved goal back to active, at the lowest priority. Any buffer payment is removed. */
export async function restoreGoal(id: string) {
  await db.transaction('rw', db.goals, db.entries, async () => {
    const goals = alive(await db.goals.toArray());
    const t = now();
    const bufferPays = (await db.entries.toArray()).filter((e) => !e.deleted && e.goalId === id && e.isBufferPayment);
    await Promise.all(bufferPays.map((e) => db.entries.update(e.id, { deleted: true, updatedAt: t })));
    await db.goals.update(id, { status: 'active', achievedAt: undefined, priority: nextPriority(goals), updatedAt: t });
  });
}

// ---------- Subgoals ----------

export type SubgoalInput = Pick<Subgoal, 'name' | 'budget' | 'notes'>;

export async function addSubgoal(goalId: string, input: SubgoalInput): Promise<string> {
  return db.transaction('rw', db.subgoals, async () => {
    const subs = alive(await db.subgoals.where('goalId').equals(goalId).toArray());
    const order = subs.reduce((m, s) => Math.max(m, s.order + 1), 0);
    const sub: Subgoal = { ...meta(), goalId, ...input, order, paid: false };
    await db.subgoals.add(sub);
    return sub.id;
  });
}

export async function updateSubgoal(id: string, patch: Partial<SubgoalInput>) {
  await db.subgoals.update(id, { ...patch, updatedAt: now() });
}

export async function moveSubgoal(id: string, newIndex: number) {
  await db.transaction('rw', db.subgoals, async () => {
    const sub = await db.subgoals.get(id);
    if (!sub) return;
    const subs = alive(await db.subgoals.where('goalId').equals(sub.goalId).toArray());
    const t = now();
    await Promise.all(moveOrder(subs, id, newIndex).map((c) => db.subgoals.update(c.id, { order: c.order, updatedAt: t })));
  });
}

/** Deletes a subgoal. If it was paid, its payment is removed too (use unpay first if unsure). */
export async function deleteSubgoal(id: string) {
  await db.transaction('rw', db.subgoals, db.entries, async () => {
    const t = now();
    await db.subgoals.update(id, { deleted: true, updatedAt: t });
    const pays = (await db.entries.toArray()).filter((e) => !e.deleted && e.subgoalId === id);
    await Promise.all(pays.map((e) => db.entries.update(e.id, { deleted: true, updatedAt: t })));
  });
}

// ---------- Paying a subgoal ----------

export interface PaymentPreview {
  budget: number;        // current line budget
  allocated: number;     // money currently allocated to this line
  difference: number;    // actual − budget: <0 under budget, >0 over budget
  unfunded: number;      // max(0, min(actual, budget) − allocated): paying before fully funded
  bufferAllocated: number; // what this goal's buffer currently holds (for "absorb with buffer")
  bufferBudget: number;
  balanceAfter: number;  // pool balance after the payment (warn if < 0)
}

export async function previewPayment(subgoalId: string, actualCost: number): Promise<PaymentPreview> {
  const { goals, subgoals, entries } = await loadAll();
  const sub = subgoals.find((s) => s.id === subgoalId);
  if (!sub) throw new Error('Subgoal not found');
  const summary = computeSummary(goals, subgoals, entries);
  const ga = summary.goals.find((g) => g.goalId === sub.goalId);
  const line = ga?.subgoals.find((s) => s.subgoalId === subgoalId);
  const allocated = line?.allocated ?? 0;
  return {
    budget: sub.budget,
    allocated,
    difference: actualCost - sub.budget,
    unfunded: Math.max(0, Math.min(actualCost, sub.budget) - allocated),
    bufferAllocated: ga?.bufferAllocated ?? 0,
    bufferBudget: ga?.bufferBudget ?? 0,
    balanceAfter: summary.balance - actualCost,
  };
}

export type UnderBudgetChoice =
  | { kind: 'subgoal'; subgoalId: string }   // add the leftover to another subgoal's budget
  | { kind: 'buffer' }                       // add the leftover to this goal's buffer
  | { kind: 'release' };                     // let it flow down the waterfall

export interface PayOptions {
  actualCost: number;
  date?: string;
  note?: string;
  /** Required when actualCost < budget. */
  under?: UnderBudgetChoice;
  /** When actualCost > budget: 'recover' (default) or 'buffer' (reduce this goal's buffer instead). */
  over?: 'recover' | 'buffer';
}

export async function paySubgoal(subgoalId: string, opts: PayOptions) {
  const preview = await previewPayment(subgoalId, opts.actualCost);
  await db.transaction('rw', db.goals, db.subgoals, db.entries, async () => {
    const sub = await db.subgoals.get(subgoalId);
    const goal = sub && (await db.goals.get(sub.goalId));
    if (!sub || !goal) throw new Error('Subgoal not found');
    if (sub.paid) throw new Error('This item is already paid');
    const t = now();
    const actual = opts.actualCost;
    const diff = actual - sub.budget;
    let transferTo: PoolEntry['transferTo'];
    let bufferAbsorbed = 0;
    let coveredByBuffer = 0;

    if (diff < 0) {
      const leftover = -diff;
      const choice = opts.under ?? { kind: 'release' };
      if (choice.kind === 'subgoal') {
        const target = await db.subgoals.get(choice.subgoalId);
        if (!target || target.deleted || target.goalId !== goal.id || target.id === sub.id || target.paid) {
          throw new Error('Leftover can only go to another unpaid item in the same goal');
        }
        await db.subgoals.update(target.id, { budget: target.budget + leftover, updatedAt: t });
        transferTo = { kind: 'subgoal', subgoalId: target.id, amount: leftover };
      } else if (choice.kind === 'buffer') {
        await db.goals.update(goal.id, { buffer: goal.buffer + leftover, updatedAt: t });
        transferTo = { kind: 'buffer', amount: leftover };
      }
    } else if (diff > 0 && opts.over === 'buffer') {
      bufferAbsorbed = Math.min(diff, goal.buffer);
      coveredByBuffer = Math.min(bufferAbsorbed, preview.bufferAllocated);
      await db.goals.update(goal.id, { buffer: goal.buffer - bufferAbsorbed, updatedAt: t });
    }

    const shortfall = Math.max(0, actual - preview.allocated - coveredByBuffer);

    await db.entries.add({
      ...meta(), type: 'payment', amount: actual, date: opts.date ?? today(),
      note: opts.note ?? `${goal.emoji} ${goal.name} — ${sub.name}`,
      goalId: goal.id, subgoalId: sub.id, shortfall,
      ...(transferTo ? { transferTo } : {}),
      ...(bufferAbsorbed ? { bufferAbsorbed } : {}),
    });
    await db.subgoals.update(sub.id, {
      paid: true, actualCost: actual, paidAt: opts.date ?? today(),
      originalBudget: sub.originalBudget ?? sub.budget,
      budget: actual,
      updatedAt: t,
    });
  });
}

/** Reverses a payment: removes the payment entry and undoes any budget transfer / buffer change. */
export async function unpaySubgoal(subgoalId: string) {
  await db.transaction('rw', db.goals, db.subgoals, db.entries, async () => {
    const sub = await db.subgoals.get(subgoalId);
    if (!sub) return;
    const t = now();
    const pays = (await db.entries.toArray()).filter((e) => !e.deleted && e.subgoalId === subgoalId && e.type === 'payment');
    for (const p of pays) {
      if (p.transferTo?.kind === 'subgoal' && p.transferTo.subgoalId) {
        const target = await db.subgoals.get(p.transferTo.subgoalId);
        if (target) await db.subgoals.update(target.id, { budget: Math.max(0, target.budget - p.transferTo.amount), updatedAt: t });
      } else if (p.transferTo?.kind === 'buffer' || p.bufferAbsorbed) {
        const goal = await db.goals.get(sub.goalId);
        if (goal) {
          const delta = (p.bufferAbsorbed ?? 0) - (p.transferTo?.kind === 'buffer' ? p.transferTo.amount : 0);
          await db.goals.update(goal.id, { buffer: Math.max(0, goal.buffer + delta), updatedAt: t });
        }
      }
      await db.entries.update(p.id, { deleted: true, updatedAt: t });
    }
    await db.subgoals.update(subgoalId, {
      paid: false, actualCost: undefined, paidAt: undefined,
      budget: sub.originalBudget ?? sub.budget, originalBudget: undefined, updatedAt: t,
    });
  });
}

// ---------- Pool entries ----------

export async function addEntry(type: Exclude<EntryType, 'payment'>, amount: number, date = today(), note = '') {
  await db.entries.add({ ...meta(), type, amount, date, note });
}

/** Edit a deposit/withdrawal/adjust. For payments only `date` and `note` may change (unpay to change amount). */
export async function updateEntry(id: string, patch: Partial<Pick<PoolEntry, 'amount' | 'date' | 'note'>>) {
  const e = await db.entries.get(id);
  if (!e) return;
  const safe = e.type === 'payment' ? { date: patch.date ?? e.date, note: patch.note ?? e.note } : patch;
  await db.entries.update(id, { ...safe, updatedAt: now() });
}

/** Delete a deposit/withdrawal/adjust. Deleting a payment unpays its subgoal. */
export async function deleteEntry(id: string) {
  const e = await db.entries.get(id);
  if (!e) return;
  if (e.type === 'payment' && e.subgoalId) return unpaySubgoal(e.subgoalId);
  // Deleting an achieve-time buffer payment means the goal wasn't really finished: move it back to active.
  if (e.type === 'payment' && e.isBufferPayment && e.goalId) return restoreGoal(e.goalId);
  await db.entries.update(id, { deleted: true, updatedAt: now() });
}

// ---------- Settings ----------

export const defaultSettings = (): Settings => ({ id: 'settings', language: 'en', theme: 'system', updatedAt: now() });

export async function saveSettings(patch: Partial<Omit<Settings, 'id'>>) {
  const cur = (await db.settings.get('settings')) ?? defaultSettings();
  await db.settings.put({ ...cur, ...patch, updatedAt: now() });
}

// ---------- Backup ----------

export interface Backup {
  app: 'bucketlist';
  version: 1;
  exportedAt: string;
  goals: Goal[];
  subgoals: Subgoal[];
  entries: PoolEntry[];
  settings?: Settings;
}

export async function exportBackup(): Promise<Backup> {
  const [goals, subgoals, entries, settings] = await Promise.all([
    db.goals.toArray(), db.subgoals.toArray(), db.entries.toArray(), db.settings.get('settings'),
  ]);
  return { app: 'bucketlist', version: 1, exportedAt: now(), goals, subgoals, entries, settings };
}

/**
 * Replaces ALL data with the backup. Every restored record gets a fresh `updatedAt`, and every current
 * record missing from the backup becomes a deleted tombstone, so after sync the cloud and other devices
 * match the backup exactly ("restore wins"). Throws if the file is not a BucketList backup.
 */
export async function importBackup(data: unknown) {
  const b = data as Backup;
  if (!b || b.app !== 'bucketlist' || !Array.isArray(b.goals) || !Array.isArray(b.subgoals) || !Array.isArray(b.entries)) {
    throw new Error('Not a BucketList backup file');
  }
  await db.transaction('rw', db.goals, db.subgoals, db.entries, db.settings, async () => {
    type Rec = { id: string; updatedAt: string; deleted?: boolean };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const restore = async (table: Table<any, string>, incoming: Rec[]) => {
      const keep = new Set(incoming.map((x) => x.id));
      const tombstones = ((await table.toArray()) as Rec[])
        .filter((x) => !keep.has(x.id))
        .map((x) => ({ ...x, deleted: true, updatedAt: now() }));
      await table.clear();
      await table.bulkAdd([...incoming.map((x) => ({ ...x, updatedAt: now() })), ...tombstones]);
    };
    await restore(db.goals, b.goals);
    await restore(db.subgoals, b.subgoals);
    await restore(db.entries, b.entries);
    if (b.settings) await db.settings.put({ ...b.settings, updatedAt: now() });
  });
}
