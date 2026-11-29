// Output contract of the waterfall engine (src/engine/waterfall.ts).
// All money in sen.

export interface SubgoalAllocation {
  subgoalId: string;
  budget: number;      // current budget (actual cost if paid)
  allocated: number;   // money from the pool currently sitting in this line (0 if paid)
  paid: boolean;
  actualCost?: number;
  /** progress 0..1 — paid lines are 1 */
  progress: number;
}

export interface GoalAllocation {
  goalId: string;
  budget: number;          // Σ subgoal budgets + buffer
  saved: number;           // Σ actual paid + Σ allocated (subgoals + buffer)
  remaining: number;       // budget - saved, >= 0
  progress: number;        // saved / budget, 0..1 (1 if budget is 0)
  bufferBudget: number;
  bufferAllocated: number;
  subgoals: SubgoalAllocation[];   // in fill order
  /** true when every subgoal is paid and the buffer is fully allocated — eligible for "Achieved" */
  readyToAchieve: boolean;
}

export interface Summary {
  balance: number;          // current pool balance (can be negative)
  toRecover: number;        // outstanding shortfall from payments not yet covered by later deposits
  activeBudgetTotal: number;  // Σ budget of active goals
  activeSavedTotal: number;   // Σ saved of active goals
  unallocated: number;      // money left after every active goal is fully funded (>= 0)
  leaveDaysTotal: number;   // Σ leaveDays of active goals
  goals: GoalAllocation[];  // ACTIVE goals only, in priority order
}
