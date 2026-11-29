import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { defaultSettings } from './actions';
import { computeSummary } from './engine/waterfall';
import type { Goal, PoolEntry, Settings, Subgoal } from './types';
import type { Summary } from './engine/types';

export interface AppData {
  goals: Goal[];          // all non-deleted goals (active + achieved)
  subgoals: Subgoal[];    // all non-deleted subgoals
  entries: PoolEntry[];   // all non-deleted entries, newest first (date desc, createdAt desc)
  summary: Summary;
  settings: Settings;
}

/** Live view of everything; re-renders on any database change. `undefined` while loading. */
export function useAppData(): AppData | undefined {
  return useLiveQuery(async () => {
    const [g, s, e, st] = await Promise.all([
      db.goals.toArray(), db.subgoals.toArray(), db.entries.toArray(), db.settings.get('settings'),
    ]);
    const goals = g.filter((x) => !x.deleted);
    const subgoals = s.filter((x) => !x.deleted);
    const entries = e
      .filter((x) => !x.deleted)
      .sort((a, b) => (a.date === b.date ? b.createdAt.localeCompare(a.createdAt) : b.date.localeCompare(a.date)));
    return { goals, subgoals, entries, summary: computeSummary(goals, subgoals, entries), settings: st ?? defaultSettings() };
  });
}
