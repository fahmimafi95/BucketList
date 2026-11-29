// Canvas 2D renderers for the PNG share cards. Browser-only.
import type { Goal, Language, Subgoal } from '../types';
import type { Summary } from '../engine/types';
import { formatRM } from '../money';
import { strings } from './strings';
import { formatDate, goalInfo, percent, subgoalName, truncate } from './format';
import { CARD_WIDTH as W, PAD, barFillWidth, goalLayout, summaryLayout, GOAL_HERO_H, GOAL_LINE_H, SUM_ROW_H, SUM_EMPTY_H } from './layout';

const EMOJI_STACK = '"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"';
const TEXT_STACK = `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, ${EMOJI_STACK}, sans-serif`;

const font = (size: number, weight = 400) => `${weight} ${size}px ${TEXT_STACK}`;
const emojiFont = (size: number) => `${size}px ${EMOJI_STACK}, sans-serif`;

interface Palette {
  bg: string;
  card: string;
  border: string;
  text: string;
  muted: string;
  track: string;
  accent: string;
  red: string;
  green: string;
}

const PALETTES: Record<'light' | 'dark', Palette> = {
  light: {
    bg: '#f1f5f9',
    card: '#ffffff',
    border: '#e2e8f0',
    text: '#0f172a',
    muted: '#64748b',
    track: '#e2e8f0',
    accent: '#0f766e',
    red: '#dc2626',
    green: '#16a34a',
  },
  dark: {
    bg: '#0b1220',
    card: '#111a2e',
    border: '#1e293b',
    text: '#f1f5f9',
    muted: '#94a3b8',
    track: '#1e293b',
    accent: '#2dd4bf',
    red: '#f87171',
    green: '#4ade80',
  },
};

type Ctx = CanvasRenderingContext2D;

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function card(ctx: Ctx, p: Palette, x: number, y: number, w: number, h: number) {
  roundRect(ctx, x, y, w, h, 28);
  ctx.fillStyle = p.card;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = p.border;
  ctx.stroke();
}

function bar(ctx: Ctx, p: Palette, x: number, y: number, w: number, h: number, progress: number, color: string) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = p.track;
  ctx.fill();
  const fw = barFillWidth(progress, w, h);
  if (fw > 0) {
    roundRect(ctx, x, y, fw, h, h / 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
}

function text(ctx: Ctx, s: string, x: number, y: number, f: string, color: string, align: CanvasTextAlign = 'left', maxWidth?: number) {
  ctx.font = f;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  const out = maxWidth !== undefined ? truncate(s, maxWidth, (t) => ctx.measureText(t).width) : s;
  ctx.fillText(out, x, y);
  return ctx.measureText(out).width;
}

function measure(ctx: Ctx, s: string, f: string) {
  ctx.font = f;
  return ctx.measureText(s).width;
}

/** Pill badge like "#1"; returns its width. */
function badge(ctx: Ctx, label: string, x: number, centerY: number, size: number, bg: string) {
  const f = font(size, 700);
  const w = measure(ctx, label, f) + size * 0.9;
  const h = size * 1.55;
  roundRect(ctx, x, centerY - h / 2, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.font = f;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, centerY + 1);
  ctx.textBaseline = 'alphabetic';
  return w;
}

function emoji(ctx: Ctx, e: string, x: number, y: number, size: number) {
  ctx.font = emojiFont(size);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(e, x, y);
  return ctx.measureText(e).width;
}

async function prepareCanvas(height: number, p: Palette): Promise<{ canvas: HTMLCanvasElement; ctx: Ctx }> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      /* ignore */
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not supported');
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

function toPNG(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode PNG'))), 'image/png');
  });
}

// ---------------------------------------------------------------------------

export interface SummaryDrawInput {
  summary: Summary;
  goals: Goal[];
  lang: Language;
  theme: 'light' | 'dark';
}

export async function drawSummaryCard({ summary, goals, lang, theme }: SummaryDrawInput, now = new Date()): Promise<Blob> {
  const t = strings(lang);
  const p = PALETTES[theme] ?? PALETTES.light;
  const L = summaryLayout(summary.goals.length, summary.toRecover > 0, summary.unallocated > 0);
  const { canvas, ctx } = await prepareCanvas(L.height, p);
  const left = PAD;
  const right = W - PAD;
  const inner = 36;

  // Header
  text(ctx, t.appName, left, PAD + 36, font(34, 700), p.accent);
  text(ctx, t.title, left, PAD + 110, font(62, 800), p.text, 'left', right - left);
  text(ctx, formatDate(now, lang), left, PAD + 160, font(32, 500), p.muted);

  // Stats
  card(ctx, p, left, L.statsY, right - left, L.statsH);
  const sx = left + inner;
  const sr = right - inner;
  let y = L.statsY + 64;
  text(ctx, t.pool, sx, y, font(32, 500), p.muted);
  text(ctx, formatRM(summary.balance), sr, y + 4, font(48, 800), summary.balance < 0 ? p.red : p.text, 'right');
  y += 62;
  const total = summary.activeBudgetTotal > 0 ? summary.activeSavedTotal / summary.activeBudgetTotal : 1;
  text(ctx, `${t.saved} · ${percent(total)}%`, sx, y, font(32, 500), p.muted);
  text(ctx, `${formatRM(summary.activeSavedTotal)} / ${formatRM(summary.activeBudgetTotal)}`, sr, y, font(36, 700), p.text, 'right');
  bar(ctx, p, sx, y + 22, sr - sx, 24, total, p.accent);
  if (summary.toRecover > 0) {
    text(ctx, `${t.toRecover}: ${formatRM(summary.toRecover)}`, sx, L.statsY + L.statsH - 32, font(36, 800), p.red, 'left', sr - sx);
  }

  // Goal rows
  if (L.emptyY !== null) {
    card(ctx, p, left, L.emptyY, right - left, SUM_EMPTY_H);
    text(ctx, t.noGoals, W / 2, L.emptyY + SUM_EMPTY_H / 2 + 12, font(34, 500), p.muted, 'center');
  }
  summary.goals.forEach((ga, i) => {
    const info = goalInfo(goals, ga.goalId, i);
    const y0 = L.rowsY[i];
    card(ctx, p, left, y0, right - left, SUM_ROW_H);
    const x0 = left + 28;
    const xr = right - 28;
    const line1 = y0 + 60;
    let x = x0;
    x += badge(ctx, `#${info.priority}`, x, line1 - 13, 26, info.color) + 16;
    x += emoji(ctx, info.emoji, x, line1 + 2, 42) + 14;
    const pct = `${percent(ga.progress)}%`;
    const pctW = measure(ctx, pct, font(40, 800));
    text(ctx, pct, xr, line1, font(40, 800), p.text, 'right');
    text(ctx, info.name, x, line1, font(38, 700), p.text, 'left', xr - pctW - 24 - x);
    bar(ctx, p, x0, y0 + 88, xr - x0, 24, ga.progress, info.color);
    const line3 = y0 + 150;
    const leave = info.leaveDays > 0 ? t.leave(info.leaveDays) : '';
    const leaveW = leave ? text(ctx, leave, xr, line3, font(30, 500), p.muted, 'right') : 0;
    text(ctx, `${formatRM(ga.saved)} / ${formatRM(ga.budget)}`, x0, line3, font(30, 600), p.muted, 'left', xr - x0 - leaveW - 24);
  });

  // Footer
  let fy = L.footerY + 44;
  text(ctx, `🏖️ ${t.totalLeave}: ${t.days(summary.leaveDaysTotal)}`, left, fy, font(32, 600), p.text, 'left', right - left);
  if (summary.unallocated > 0) {
    fy += 50;
    text(ctx, `✨ ${t.unallocated}: ${formatRM(summary.unallocated)}`, left, fy, font(32, 600), p.text, 'left', right - left);
  }

  return toPNG(canvas);
}

export interface GoalDrawInput extends SummaryDrawInput {
  subgoals: Subgoal[];
  goalId: string;
}

export async function drawGoalCard({ summary, goals, subgoals, goalId, lang, theme }: GoalDrawInput, now = new Date()): Promise<Blob> {
  const t = strings(lang);
  const p = PALETTES[theme] ?? PALETTES.light;
  const idx = summary.goals.findIndex((g) => g.goalId === goalId);
  const ga = summary.goals[idx];
  if (!ga) throw new Error(`Goal ${goalId} is not an active goal in the summary`);
  const info = goalInfo(goals, goalId, idx);

  interface Line { name: string; progress: number; right: string; rightColor: string; amounts: string }
  const lines: Line[] = ga.subgoals.map((sa) => {
    const name = subgoalName(subgoals, sa.subgoalId);
    if (sa.paid) {
      const cost = sa.actualCost ?? sa.budget;
      return { name, progress: 1, right: `${t.paid} ${formatRM(cost)}`, rightColor: p.green, amounts: `${formatRM(cost)} / ${formatRM(sa.budget)}` };
    }
    return { name, progress: sa.progress, right: `${percent(sa.progress)}%`, rightColor: p.text, amounts: `${formatRM(sa.allocated)} / ${formatRM(sa.budget)}` };
  });
  if (ga.bufferBudget > 0) {
    const prog = ga.bufferAllocated / ga.bufferBudget;
    lines.push({ name: t.buffer, progress: prog, right: `${percent(prog)}%`, rightColor: p.text, amounts: `${formatRM(ga.bufferAllocated)} / ${formatRM(ga.bufferBudget)}` });
  }

  const L = goalLayout(lines.length);
  const { canvas, ctx } = await prepareCanvas(L.height, p);
  const left = PAD;
  const right = W - PAD;

  // Top line
  const appW = text(ctx, t.appName, left, PAD + 30, font(32, 700), p.accent);
  text(ctx, ` · ${formatDate(now, lang)}`, left + appW, PAD + 30, font(32, 500), p.muted);

  // Hero
  const hy = L.heroY;
  card(ctx, p, left, hy, right - left, GOAL_HERO_H);
  const hx = left + 40;
  const hr = right - 40;
  const emW = emoji(ctx, info.emoji, hx, hy + 122, 92);
  const nx = hx + Math.max(emW, 92) + 28;
  text(ctx, info.name, nx, hy + 88, font(52, 800), p.text, 'left', hr - nx);
  const bw = badge(ctx, `#${info.priority}`, nx, hy + 136, 26, info.color);
  if (info.leaveDays > 0) text(ctx, `🏖️ ${t.leave(info.leaveDays)}`, nx + bw + 18, hy + 147, font(30, 500), p.muted, 'left', hr - nx - bw - 18);
  text(ctx, `${percent(ga.progress)}%`, hx, hy + 284, font(100, 800), info.color);
  text(ctx, formatRM(ga.saved), hr, hy + 236, font(48, 800), p.text, 'right');
  text(ctx, `/ ${formatRM(ga.budget)}`, hr, hy + 282, font(32, 500), p.muted, 'right');
  bar(ctx, p, hx, hy + 316, hr - hx, 32, ga.progress, info.color);

  // Breakdown
  if (L.headingY !== null) text(ctx, t.breakdown, left, L.headingY + 70, font(36, 800), p.text);
  lines.forEach((ln, i) => {
    const y0 = L.linesY[i];
    card(ctx, p, left, y0, right - left, GOAL_LINE_H);
    const x0 = left + 28;
    const xr = right - 28;
    const rw = text(ctx, ln.right, xr, y0 + 52, font(32, 800), ln.rightColor, 'right');
    text(ctx, ln.name, x0, y0 + 52, font(34, 700), p.text, 'left', xr - x0 - rw - 24);
    bar(ctx, p, x0, y0 + 72, xr - x0, 18, ln.progress, info.color);
    text(ctx, ln.amounts, x0, y0 + 122, font(28, 600), p.muted, 'left', xr - x0);
  });

  return toPNG(canvas);
}
