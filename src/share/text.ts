// WhatsApp-friendly text renderers.
import type { Goal, Language, Subgoal } from '../types';
import type { Summary } from '../engine/types';
import { formatRM } from '../money';
import { strings } from './strings';
import { emojiBar, formatDate, goalInfo, percent, subgoalName } from './format';

export interface SummaryTextInput {
  summary: Summary;
  goals: Goal[];
  lang: Language;
}

export interface GoalTextInput extends SummaryTextInput {
  subgoals: Subgoal[];
  goalId: string;
}

export function renderSummaryText({ summary, goals, lang }: SummaryTextInput, now = new Date()): string {
  const t = strings(lang);
  const lines: string[] = [];
  lines.push(`*${t.appName} — ${t.title}*`);
  lines.push(formatDate(now, lang));
  lines.push('');
  lines.push(`💰 ${t.pool}: *${formatRM(summary.balance)}*`);
  const total = summary.activeBudgetTotal > 0 ? summary.activeSavedTotal / summary.activeBudgetTotal : 1;
  lines.push(
    `🎯 ${t.saved}: ${formatRM(summary.activeSavedTotal)} / ${formatRM(summary.activeBudgetTotal)} (${percent(total)}%)`,
  );
  if (summary.toRecover > 0) lines.push(`🔴 ${t.toRecover}: *${formatRM(summary.toRecover)}*`);

  if (summary.goals.length === 0) lines.push('', `_${t.noGoals}_`);
  summary.goals.forEach((ga, i) => {
    const info = goalInfo(goals, ga.goalId, i);
    const leave = info.leaveDays > 0 ? ` · ${t.leave(info.leaveDays)}` : '';
    lines.push('');
    lines.push(`*#${info.priority} ${info.emoji} ${info.name}*`);
    lines.push(`${emojiBar(ga.progress)} ${percent(ga.progress)}%`);
    lines.push(`${formatRM(ga.saved)} / ${formatRM(ga.budget)}${leave}`);
  });

  lines.push('');
  lines.push(`🏖️ ${t.totalLeave}: ${t.days(summary.leaveDaysTotal)}`);
  if (summary.unallocated > 0) lines.push(`✨ ${t.unallocated}: ${formatRM(summary.unallocated)}`);
  return lines.join('\n');
}

export function renderGoalText({ summary, goals, subgoals, goalId, lang }: GoalTextInput, now = new Date()): string {
  const t = strings(lang);
  const idx = summary.goals.findIndex((g) => g.goalId === goalId);
  const ga = summary.goals[idx];
  const info = goalInfo(goals, goalId, Math.max(0, idx));
  const lines: string[] = [];
  lines.push(`*#${info.priority} ${info.emoji} ${info.name}*`);
  lines.push(formatDate(now, lang));
  if (!ga) return lines.join('\n');

  lines.push('');
  lines.push(`${emojiBar(ga.progress)} ${percent(ga.progress)}%`);
  lines.push(`💰 *${formatRM(ga.saved)}* / ${formatRM(ga.budget)}`);
  if (info.leaveDays > 0) lines.push(`🏖️ ${t.leave(info.leaveDays)}`);

  if (ga.subgoals.length > 0 || ga.bufferBudget > 0) lines.push('', `*${t.breakdown}*`);
  for (const sa of ga.subgoals) {
    const name = subgoalName(subgoals, sa.subgoalId);
    if (sa.paid) {
      lines.push(`✅ ${name} — ${t.paid} ${formatRM(sa.actualCost ?? sa.budget)}`);
    } else {
      lines.push(`▫️ ${name}: ${formatRM(sa.allocated)} / ${formatRM(sa.budget)} (${percent(sa.progress)}%)`);
    }
  }
  if (ga.bufferBudget > 0) {
    const p = percent(ga.bufferAllocated / ga.bufferBudget);
    lines.push(`▫️ ${t.buffer}: ${formatRM(ga.bufferAllocated)} / ${formatRM(ga.bufferBudget)} (${p}%)`);
  }
  return lines.join('\n');
}
