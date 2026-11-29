// Pure layout math for the share cards (no DOM), so it can be unit-tested in node.

export const CARD_WIDTH = 1080;
export const PAD = 64;
export const GAP = 20;

// ---- Summary card ----
export const SUM_HEADER_H = 230;
export const SUM_STATS_H = 196;
export const SUM_RECOVER_H = 60;
export const SUM_ROW_H = 176;
export const SUM_EMPTY_H = 120;
export const FOOTER_LINE_H = 50;

export interface SummaryLayout {
  width: number;
  height: number;
  statsY: number;
  statsH: number;
  rowsY: number[];
  emptyY: number | null;
  footerY: number;
  footerLines: number;
}

export function summaryLayout(nGoals: number, hasRecover: boolean, hasUnallocated: boolean): SummaryLayout {
  let y = SUM_HEADER_H;
  const statsY = y;
  const statsH = SUM_STATS_H + (hasRecover ? SUM_RECOVER_H : 0);
  y += statsH + GAP * 2;
  const rowsY: number[] = [];
  let emptyY: number | null = null;
  if (nGoals === 0) {
    emptyY = y;
    y += SUM_EMPTY_H + GAP;
  } else {
    for (let i = 0; i < nGoals; i++) {
      rowsY.push(y);
      y += SUM_ROW_H + GAP;
    }
  }
  const footerY = y;
  const footerLines = 1 + (hasUnallocated ? 1 : 0);
  y += 20 + footerLines * FOOTER_LINE_H + PAD;
  return { width: CARD_WIDTH, height: y, statsY, statsH, rowsY, emptyY, footerY, footerLines };
}

// ---- Goal card ----
export const GOAL_TOP_H = 120;
export const GOAL_HERO_H = 386;
export const GOAL_HEADING_H = 96;
export const GOAL_LINE_H = 140;
export const GOAL_LINE_GAP = 16;

export interface GoalLayout {
  width: number;
  height: number;
  heroY: number;
  headingY: number | null;
  linesY: number[];
}

/** nLines = subgoal count + 1 if the buffer line is shown. */
export function goalLayout(nLines: number): GoalLayout {
  let y = GOAL_TOP_H;
  const heroY = y;
  y += GOAL_HERO_H;
  let headingY: number | null = null;
  const linesY: number[] = [];
  if (nLines > 0) {
    headingY = y;
    y += GOAL_HEADING_H;
    for (let i = 0; i < nLines; i++) {
      linesY.push(y);
      y += GOAL_LINE_H + GOAL_LINE_GAP;
    }
  } else {
    y += GAP;
  }
  y += PAD - GOAL_LINE_GAP;
  return { width: CARD_WIDTH, height: y, heroY, headingY, linesY };
}

/** Width of a progress bar's filled part; non-zero progress always shows at least a sliver. */
export function barFillWidth(progress: number, width: number, minVisible = 8): number {
  if (!Number.isFinite(progress) || progress <= 0) return 0;
  const w = Math.min(1, progress) * width;
  return Math.max(Math.min(minVisible, width), w);
}
