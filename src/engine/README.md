# Waterfall engine — rules

Pure functions, no I/O. Inputs are the raw stored records (`src/types.ts`); output is `Summary` (`src/engine/types.ts`). All money is integer **sen**.

## General
- Ignore any record with `deleted: true` everywhere.
- Ignore goals with `status: 'achieved'` for allocation and totals (they are not in `Summary.goals`).
- Ignore subgoals whose goal is missing, deleted or achieved.

## Entry replay (`computeBalance`, and `toRecover`)
Sort entries by `date` ascending, then `createdAt` ascending. Replay:

| type | balance | toRecover (outstanding) |
|---|---|---|
| deposit | `+= amount` | `= max(0, outstanding − amount)` |
| withdrawal | `−= amount` | unchanged |
| payment | `−= amount` | `+= shortfall ?? 0` |
| adjust | `= amount` | if the new balance is higher than before, the increase counts like a deposit (reduces outstanding); otherwise unchanged |

The balance may go negative.

## Allocation (strict waterfall)
`available = max(0, balance)`.

Active goals are sorted by `priority` ascending (ties: `createdAt` ascending). For each goal:
1. Its subgoals sorted by `order` ascending (ties: `createdAt`).
   - **Paid** subgoal: needs nothing. `budget = actualCost ?? budget`, `allocated = 0`, `progress = 1`.
   - **Unpaid** subgoal: `allocated = min(available, budget)`; `available −= allocated`; `progress = budget ? allocated / budget : 1`.
2. Then the goal's **buffer**: `bufferAllocated = min(available, buffer)`; `available −= bufferAllocated`.

Goal figures:
- `budget = Σ subgoal budgets (paid lines use actualCost) + buffer`
- `saved = Σ actualCost of paid lines + Σ allocated of unpaid lines + bufferAllocated`
- `remaining = max(0, budget − saved)`, `progress = budget ? min(1, saved / budget) : 1`
- `readyToAchieve = budget > 0 && every subgoal paid && bufferAllocated === buffer`

`unallocated = available` left after the last goal.
`leaveDaysTotal = Σ leaveDays` of active goals. `activeBudgetTotal`, `activeSavedTotal` are sums over active goals.

### Why "To recover" does not reserve balance
A payment larger than what was allocated to its line has already lowered the real pool balance, so the waterfall automatically takes that money from the *lowest-priority* funded lines — and the next deposit automatically refills exactly those lines first. `toRecover` is therefore a **display figure** ("you are RM X behind because of overspends and early payments; your next deposits recover it"). Reserving balance for it would count the same money twice.

## Priority helpers (`src/engine/priority.ts`)
- `movePriority(goals, goalId, newPriority)`: among **active, non-deleted** goals, move `goalId` to `newPriority` (clamped to 1..n) and renumber all to 1..n with no gaps. Returns `{ id, priority }[]` for goals whose priority changed.
- `normalizePriorities(goals)`: renumber active goals to 1..n keeping current order (used after delete/achieve). Same return shape.
- `nextPriority(goals)`: n + 1.
- `moveOrder(subgoals, subgoalId, newIndex)`: same idea for subgoals of one goal, 0-based `order`. Returns `{ id, order }[]` changed.
