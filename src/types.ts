// Core data contract for BucketList. All money values are in sen (integer, 1 RM = 100 sen)
// to avoid floating-point errors. Convert only at the UI edge (see src/money.ts).

/** Fields every stored record carries, so Milestone 2 can sync with Supabase. */
export interface SyncMeta {
  id: string;          // uuid
  createdAt: string;   // ISO timestamp
  updatedAt: string;   // ISO timestamp, bumped on every change (last-write-wins)
  deleted?: boolean;   // soft delete (tombstone) — hidden from the app, kept for sync
}

export interface Goal extends SyncMeta {
  name: string;
  emoji: string;        // e.g. "🏠"
  color: string;        // hex, e.g. "#0f766e"
  priority: number;     // unique among ACTIVE goals, 1 = highest
  leaveDays: number;    // required leave days (can be 0, may be fractional e.g. 0.5)
  buffer: number;       // "Buffer / Other" amount in sen, added on top of subgoals
  notes: string;
  status: 'active' | 'achieved';
  achievedAt?: string;  // ISO date when achieved
}

export interface Subgoal extends SyncMeta {
  goalId: string;
  name: string;
  budget: number;       // sen. If paid over budget, this is raised to the actual cost.
  order: number;        // fill order within the goal, 0 = first
  notes: string;
  paid: boolean;
  actualCost?: number;  // sen, set when paid
  paidAt?: string;      // ISO date
  originalBudget?: number; // sen, budget before it was raised by an overspend (for "budget vs actual")
}

/**
 * A pool history entry. The pool balance is derived by replaying entries in
 * chronological order (date, then createdAt).
 * - deposit:    +amount
 * - withdrawal: -amount
 * - adjust:     balance is SET to `amount` (a "set balance to X" correction)
 * - payment:    -amount, created when a subgoal (or a goal's buffer on achieve) is paid
 */
export type EntryType = 'deposit' | 'withdrawal' | 'adjust' | 'payment';

export interface PoolEntry extends SyncMeta {
  type: EntryType;
  amount: number;        // sen, always >= 0 (for adjust: the new balance, may be 0)
  date: string;          // ISO date (YYYY-MM-DD) chosen by the user
  note: string;
  goalId?: string;       // for payments
  subgoalId?: string;    // for subgoal payments (absent for a buffer payment)
  /**
   * For payments: the part of the payment that was NOT covered by money already
   * allocated to that line at payment time (overspend and/or paying before fully
   * funded). Feeds the "To recover" figure. 0 if fully covered.
   */
  shortfall?: number;
  /** For payments under budget: where the leftover went (so "unpay" can reverse it). */
  transferTo?: { kind: 'subgoal' | 'buffer'; subgoalId?: string; amount: number };
  /** For payments over budget absorbed by the goal's buffer: amount taken off the buffer. */
  bufferAbsorbed?: number;
  /** For a buffer payment made when a goal is marked achieved. */
  isBufferPayment?: boolean;
}

export type Language = 'en' | 'ms';
export type Theme = 'light' | 'dark' | 'system';

export interface Settings {
  id: 'settings';
  language: Language;
  theme: Theme;
  updatedAt: string;
}
