// Share-card module CONTRACT (implemented). Owned by the share-card team.
import type { Goal, Language, Subgoal } from '../types';
import type { Summary } from '../engine/types';
import { drawGoalCard, drawSummaryCard } from './canvas';
import { renderGoalText, renderSummaryText } from './text';

export { shareFilename } from './format';

export interface SummaryCardInput {
  summary: Summary;
  goals: Goal[];          // all non-deleted goals (used to look up name/emoji/color/leaveDays)
  lang: Language;
  theme: 'light' | 'dark';
}

export interface GoalCardInput extends SummaryCardInput {
  subgoals: Subgoal[];    // all non-deleted subgoals
  goalId: string;         // the active goal to render, with its subgoal breakdown
}

/** PNG of the overall summary (all active goals in priority order). */
export async function summaryCardPNG(input: SummaryCardInput): Promise<Blob> {
  return drawSummaryCard(input);
}

/** PNG of one goal including its subgoal breakdown. Rejects if goalId is not in summary.goals. */
export async function goalCardPNG(input: GoalCardInput): Promise<Blob> {
  return drawGoalCard(input);
}

/** WhatsApp-friendly text version of the summary (emoji progress bars). */
export function summaryText(input: Omit<SummaryCardInput, 'theme'>): string {
  return renderSummaryText(input);
}

/** WhatsApp-friendly text version of one goal. */
export function goalText(input: Omit<GoalCardInput, 'theme'>): string {
  return renderGoalText(input);
}

/**
 * Opens the OS share sheet with the PNG (Web Share API Level 2) so the user can pick WhatsApp;
 * falls back to downloading the file when file sharing is unsupported (e.g. some desktop browsers).
 */
export async function shareOrDownload(blob: Blob, filename: string, text?: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], filename, { type: blob.type || 'image/png' });
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  let canShare = false;
  try {
    canShare = !!nav?.canShare?.({ files: [file] });
  } catch {
    canShare = false;
  }
  if (canShare && nav?.share) {
    try {
      await nav.share(text ? { files: [file], text } : { files: [file] });
      return 'shared';
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return 'cancelled';
      // e.g. NotAllowedError (user activation expired) — fall through to download.
    }
  }
  download(blob, filename);
  return 'downloaded';
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
