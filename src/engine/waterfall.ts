import type { Goal, PoolEntry, Subgoal } from '../types';
import type { Summary } from './types';

/**
 * STUB — to be implemented by the engine team. See src/engine/README.md for the rules.
 */
export function computeBalance(_entries: PoolEntry[]): number {
  throw new Error('not implemented');
}

export function computeSummary(_goals: Goal[], _subgoals: Subgoal[], _entries: PoolEntry[]): Summary {
  throw new Error('not implemented');
}
