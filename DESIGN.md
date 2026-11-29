# BucketList — Design (v1)

Agreed via design interview on 2026-11-29. Status: **Milestones 1 & 2 shipped** — live at https://fahmimafi95.github.io/BucketList/ (verified on Windows and phone, 2026-11-29).

## 1. Purpose
Track savings toward life goals (e.g. Buy a house, Trip to Cameron, Prepare for newborn). One savings pool flows into goals by priority; progress can be shared to WhatsApp as an image.

## 2. Platform & stack
| Item | Decision |
|---|---|
| App type | Installable PWA — one codebase for Windows, iPhone, Android |
| Users | Single user (owner), multiple devices |
| Sync | Supabase (free tier), Google sign-in, Row-Level Security per user |
| Offline | Full offline read/write; auto-sync when online; last-write-wins on conflicts |
| Hosting | GitHub Pages, public repo `github.com/fahmimafi95/BucketList` → `fahmimafi95.github.io/BucketList` |
| Project folder | `C:\Users\fahmi\Projects\BucketList` (outside OneDrive; GitHub is the backup) |
| Currency | RM (MYR) only |
| Language | English / Bahasa Melayu, switchable |
| Theme | Light / Dark, switchable; clean modern style |

## 3. Data model
- **Goal**: name, emoji, colour, priority (unique integer, 1 = highest), required leave days (number), buffer/other amount (fixed RM), notes, status (active / achieved + achieved date).
  - **Goal budget = Σ subgoal budgets + buffer.**
- **Subgoal**: name, budget (RM), order within goal (drag-to-reorder), notes, paid flag, actual cost, paid date.
- **Pool entry** (history): type = deposit | withdrawal | balance adjustment ("set balance to X") | payment (from ticking a subgoal paid); amount, date, note. All entries editable/deletable; everything recalculates instantly.
- **Recovery item**: amount to recover, created by overspends and by early (under-funded) payments.

## 4. Priority rules
- Priorities are unique. Changing a goal's priority renumbers the others automatically (also drag-to-reorder).

## 5. Waterfall allocation engine (core logic)
Pool balance = Σ deposits − Σ withdrawals − Σ payments, with adjustments resetting the balance.
Allocation is recomputed from the balance every time, in this strict order:
1. **"To recover"** items (shown in red) — filled first.
2. Active goals by priority (1, 2, 3 …), each strictly filled before the next.
3. Within a goal: unpaid subgoals in their drag order, then **Buffer/Other** last.
4. Remainder → **"Unallocated: RM X — add a new goal"**.

Paid subgoals need no further funding and drop out of the waterfall.

### Paying a subgoal (tick "Paid")
Asks for the actual cost. The actual cost is deducted from the pool as a payment entry; the line keeps "budget vs actual".
- **Under budget** (e.g. budget 800, actual 750 → RM50 left) — prompt with three choices:
  (a) add the RM50 to another subgoal's budget (pick which), (b) add it to this goal's Buffer, (c) release it (goal budget shrinks; money flows down the waterfall).
- **Over budget** (e.g. actual 900 → RM100 over): the line's budget becomes 900, an "RM100 over budget" warning is shown, and the overspend becomes a **To recover** item at the top of the waterfall. Option to instead absorb it by reducing the goal's Buffer.
- **Paid before fully funded**: allowed. The unfunded part becomes a **To recover** item. Warn if the pool would go negative.

### Achieved goals
When all subgoals are paid and the buffer is covered, the goal moves to the **Achieved** archive (e.g. "Trip to Cameron ✅ Mar 2027"), leaves the waterfall, and stays viewable.

## 6. Leave days
v1: a number per goal plus a total across active goals. (Later: track against remaining annual leave.)

## 7. WhatsApp share
- Main option: a PNG summary card shared through the OS share sheet (Web Share API), with download as a fallback where sharing isn't supported.
- Card contents: title + date; total pool vs total of goal budgets; "To recover" (red) if any; one row per active goal in priority order (emoji, name, progress bar, RM saved / RM budget, %, leave days); total leave days. No subgoals and no achieved goals.
- Single-goal share option including that goal's subgoal breakdown.
- "Copy as text" fallback with emoji progress bars.

## 8. Settings
Language, theme, sign-in/out, **Export backup (JSON)** / **Import backup**.

## 9. Delivery plan
- **Milestone 1** — full app running locally on Windows with on-device storage: goals, subgoals, pool, waterfall, paying flows, archive, share card, EN/MS, light/dark, export/import.
- **Milestone 2** — Supabase sync + Google sign-in + offline sync + GitHub Pages deploy, then install on iPhone and Android.
- Owner tasks at Milestone 2 (step-by-step guide provided): create a Supabase project and run the provided SQL; create/approve the GitHub repo push.

Team (subagents, coordinated by Claude as manager): Data & logic (waterfall engine + tests), UI (screens, i18n, theming), Sync (Supabase + offline), Share card (image export), Release (deploy).

## 10. Parked for later
- Target dates and "RM needed per month".
- Tracking against remaining annual leave.
- Manual earmarks outside the waterfall.
- Sharing with a spouse or other users.

## 11. Manager's refinements during build (2026-11-29)
- **"To recover" is a display figure, not a reserved amount.** A payment beyond what was saved for its line already lowers the real pool balance, so the waterfall automatically takes that money from the lowest-priority funded lines — and the next deposits automatically refill exactly those lines first. Reserving balance on top would count the same money twice. The red "To recover: RM X" shows how far behind you are, and goes down as new deposits come in.
- **Achieving a goal:** when every subgoal is paid and the buffer is fully saved, "Mark as achieved" asks whether the buffer was spent (recorded as a payment) or should be released back to the pool.
- **Paid lines:** once paid, a subgoal's budget becomes its actual cost; the original budget is kept for "budget vs actual".
- Money is stored as whole sen to avoid rounding errors.

## 12. Milestone 2 as shipped
- Sign-in: email one-time code (6 digits) only — Google dropped because OAuth redirects don't return to an installed iPhone PWA.
- Supabase emails are sent through the owner's Gmail SMTP (custom templates show the code, no link).
- Restoring a backup wins over the cloud: restored records get a fresh timestamp and anything not in the backup is deleted everywhere.
- A device holding one account's data never uploads it into a different account; the app asks to erase or sign out.
