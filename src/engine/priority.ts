import type { Goal, Subgoal } from '../types';

/** STUB — to be implemented by the engine team. See src/engine/README.md. */
export function movePriority(_goals: Goal[], _goalId: string, _newPriority: number): { id: string; priority: number }[] {
  throw new Error('not implemented');
}
export function normalizePriorities(_goals: Goal[]): { id: string; priority: number }[] {
  throw new Error('not implemented');
}
export function nextPriority(_goals: Goal[]): number {
  throw new Error('not implemented');
}
export function moveOrder(_subgoals: Subgoal[], _subgoalId: string, _newIndex: number): { id: string; order: number }[] {
  throw new Error('not implemented');
}
