import { restoreGoal } from '../actions';
import { useI18n } from '../i18n';
import { formatRM } from '../money';
import type { Goal } from '../types';
import { cssVars, useConfirm, useRun } from './common';
import { useData } from './data';
import { useNav } from './nav';

export function Achieved() {
  const { goals, subgoals, entries } = useData();
  const { t, monthYear, leave } = useI18n();
  const run = useRun();
  const confirm = useConfirm();
  const { go } = useNav();

  const achieved = goals
    .filter((g) => g.status === 'achieved')
    .sort((a, b) => (b.achievedAt ?? '').localeCompare(a.achievedAt ?? ''));

  async function onRestore(g: Goal) {
    const ok = await confirm({
      title: t('restoreTitle', { name: g.name }),
      message: t('restoreMsg'),
      confirmLabel: t('restore'),
    });
    if (ok && (await run(() => restoreGoal(g.id), t('restoredToast', { name: g.name })))) go({ name: 'goal', id: g.id });
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>{t('achievedTitle')}</h1>
      </header>
      {achieved.length === 0 ? (
        <div className="empty">
          <div className="empty-art" aria-hidden="true">
            🏆
          </div>
          <p>{t('achievedEmpty')}</p>
        </div>
      ) : (
        <ul className="achieved-list">
          {achieved.map((g) => {
            const subs = subgoals
              .filter((s) => s.goalId === g.id)
              .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
            const bufferSpent = entries
              .filter((e) => e.type === 'payment' && e.isBufferPayment && e.goalId === g.id)
              .reduce((n, e) => n + e.amount, 0);
            const budget = subs.reduce((n, s) => n + (s.originalBudget ?? s.budget), 0) + g.buffer;
            const spent = subs.reduce((n, s) => n + (s.paid ? (s.actualCost ?? s.budget) : 0), 0) + bufferSpent;
            return (
              <li key={g.id} className="card achieved-card" style={cssVars({ '--goal': g.color })}>
                <div className="achieved-title">
                  <span aria-hidden="true">{g.emoji}</span>
                  <strong>{g.name}</strong>
                  <span>✅</span>
                  {g.achievedAt && <span className="muted">{monthYear(g.achievedAt)}</span>}
                </div>
                <div className="achieved-figures">
                  <span>
                    {t('budget')}: <strong>{formatRM(budget)}</strong>
                  </span>
                  <span>
                    {t('actual')}: <strong>{formatRM(spent)}</strong>
                  </span>
                  {g.leaveDays > 0 && <span className="chip">🏖️ {leave(g.leaveDays)}</span>}
                </div>
                {subs.length > 0 && (
                  <details className="achieved-details">
                    <summary>{t('showBreakdown', { n: subs.length })}</summary>
                    <ul>
                      {subs.map((s) => (
                        <li key={s.id}>
                          <span>{s.name}</span>
                          <span className="muted">
                            {s.paid
                              ? (s.originalBudget ?? s.budget) !== (s.actualCost ?? s.budget)
                                ? t('paidLine', { actual: formatRM(s.actualCost ?? s.budget), budget: formatRM(s.originalBudget ?? s.budget) })
                                : t('paidLineExact', { actual: formatRM(s.actualCost ?? s.budget) })
                              : formatRM(s.budget)}
                          </span>
                        </li>
                      ))}
                      {g.buffer > 0 && (
                        <li>
                          <span>{t('buffer')}</span>
                          <span className="muted">{bufferSpent > 0 ? t('bufferWasSpent', { amount: formatRM(bufferSpent) }) : t('bufferWasReleased', { amount: formatRM(g.buffer) })}</span>
                        </li>
                      )}
                    </ul>
                  </details>
                )}
                <div className="achieved-actions">
                  <button type="button" className="btn btn-sm" onClick={() => void onRestore(g)}>
                    {t('restore')}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
