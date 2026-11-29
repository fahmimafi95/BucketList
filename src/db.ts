import Dexie, { type EntityTable } from 'dexie';
import type { Goal, PoolEntry, Settings, Subgoal } from './types';

// On-device storage (IndexedDB). Milestone 2 adds Supabase sync on top of these tables.
export const db = new Dexie('bucketlist') as Dexie & {
  goals: EntityTable<Goal, 'id'>;
  subgoals: EntityTable<Subgoal, 'id'>;
  entries: EntityTable<PoolEntry, 'id'>;
  settings: EntityTable<Settings, 'id'>;
};

db.version(1).stores({
  goals: 'id, updatedAt',
  subgoals: 'id, goalId, updatedAt',
  entries: 'id, date, updatedAt',
  settings: 'id',
});

// Strictly increasing timestamps, so entries created in the same millisecond still replay in creation order.
let lastNow = 0;
export const now = () => {
  const t = Math.max(Date.now(), lastNow + 1);
  lastNow = t;
  return new Date(t).toISOString();
};
/** Called by sync with timestamps seen from other devices, so later local edits always win over them. */
export const observeTimestamp = (iso: string) => {
  const t = Date.parse(iso);
  if (Number.isFinite(t) && t > lastNow) lastNow = t;
};
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const uuid = () => crypto.randomUUID();
