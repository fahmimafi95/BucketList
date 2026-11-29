import { useMemo, useState } from 'react';
import type { GoalAllocation } from '../engine/types';
import { useI18n } from '../i18n';
import { formatRM } from '../money';
import type { Goal } from '../types';
import { cssVars, ProgressBar } from './common';
import { useData } from './data';
import { EntryDialog, type NewEntryType } from './EntryDialog';
import { pct } from './format';
import { IconMinus, IconPlus, IconScale, IconShare } from './icons';
import { useNav } from './nav';
import { ShareSheet } from './ShareSheet';
import { SignInToSyncLink } from './sync';

export function QuickActions({ onEntry, onShare }: { onEntry: (t: NewEntryType) => void; onShare?: () => void }) {
  const { t } = useI18n();
  return (
    <div className={`quick-actions${onShare ? '' : ' three'}`}>
      <button type="button" className="quick-btn quick-deposit" onClick={() => onEntry('deposit')}>
        <IconPlus />
        <span>{t('deposit')}</span>
      </button>
      <button type="button" className="quick-btn" onClick={() => onEntry('withdrawal')}>
        <IconMinus />
        <span>{t('withdraw')}</span>
      </button>
      <button type="button" className="quick-btn" onClick={() => onEntry('adjust')}>
        <IconScale />
        <span>{t('setBalanceShort')}</span>
      </button>
      {onShare && (
        <button type="button" className="quick-btn" onClick={onShare}>
          <IconShare />
          <span>{t('share')}</span>
        </button>
      )}
    </div>
  );
}

export function GoalCard({ goal, ga, onOpen }: { goal: Goal; ga: GoalAllocation; onOpen: () => void }) {
  const { t, leave } = useI18n();
  return (
    <li>
      <button type="button" className="goal-card" style={cssVars({ '--goal': goal.color })} onClick={onOpen}>
        <span className="goal-card-top">
          <span className="prio-badge" aria-label={t('priorityN', { n: goal.priority })}>
            {goal.priority}
          </span>
          <span className="goal-emoji" aria-hidden="true">
            {goal.emoji}
          </span>
          <span className="goal-card-name">{goal.name}</span>
          <span className="goal-card-pct">{pct(ga.progress)}%</span>
        </span>
        <ProgressBar value={ga.progress} color={goal.color} label={goal.name} />
        <span className="goal-card-meta">
          <span>
            <strong>{formatRM(ga.saved)}</strong> / {formatRM(ga.budget)}
          </span>
          {goal.leaveDays > 0 && <span className="chip">🏖️ {leave(goal.leaveDays)}</span>}
        </span>
        {ga.readyToAchieve && <span className="chip chip-success">🎉 {t('readyToAchieveShort')}</span>}
      </button>
    </li>
  );
}

function Welcome() {
  const { t } = useI18n();
  const { go } = useNav();
  return (
    <div className="welcome">
      <div className="welcome-art" aria-hidden="true">
        🪣
      </div>
      <h1>{t('welcomeTitle')}</h1>
      <p className="welcome-lead">{t('welcomeLead')}</p>
      <ol className="welcome-steps">
        <li>
          <span aria-hidden="true">🎯</span>
          <span>{t('welcomeStep1')}</span>
        </li>
        <li>
          <span aria-hidden="true">💰</span>
          <span>{t('welcomeStep2')}</span>
        </li>
        <li>
          <span aria-hidden="true">📲</span>
          <span>{t('welcomeStep3')}</span>
        </li>
      </ol>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => go({ name: 'addGoal' })}>
        {t('addFirstGoal')}
      </button>
      <button type="button" className="btn btn-link" onClick={() => go({ name: 'settings' })}>
        {t('welcomeImport')}
      </button>
      <SignInToSyncLink />
    </div>
  );
}

export function Dashboard() {
  const { summary, goals, entries } = useData();
  const { t, leave } = useI18n();
  const { go } = useNav();
  const [entry, setEntry] = useState<NewEntryType | null>(null);
  const [sharing, setSharing] = useState(false);
  const byId = useMemo(() => new Map(goals.map((g) => [g.id, g])), [goals]);

  if (goals.length === 0 && entries.length === 0) return <Welcome />;

  const rows = summary.goals.flatMap((ga) => {
    const g = byId.get(ga.goalId);
    return g ? [{ ga, g }] : [];
  });
  const overall = summary.activeBudgetTotal > 0 ? summary.activeSavedTotal / summary.activeBudgetTotal : 0;

  return (
    <div className="screen dashboard">
      <header className="screen-head">
        <h1>{t('dashboardTitle')}</h1>
      </header>

      <section className="card pool-card" aria-labelledby="pool-label">
        <div id="pool-label" className="pool-label">
          {t('poolBalance')}
        </div>
        <div className={`pool-balance${summary.balance < 0 ? ' negative' : ''}`}>{formatRM(summary.balance)}</div>
        <div className="pool-progress">
          <ProgressBar value={overall} size="lg" label={t('savedVsBudget')} />
          <div className="pool-progress-text">
            <span>{t('savedOfBudget', { saved: formatRM(summary.activeSavedTotal), budget: formatRM(summary.activeBudgetTotal) })}</span>
            <strong>{pct(overall)}%</strong>
          </div>
        </div>
        {summary.leaveDaysTotal > 0 && (
          <div className="pool-leave">
            🏖️ {t('leaveTotal')}: <strong>{leave(summary.leaveDaysTotal)}</strong>
          </div>
        )}
      </section>

      <QuickActions onEntry={setEntry} onShare={() => setSharing(true)} />

      {summary.toRecover > 0 && (
        <section className="banner banner-danger" role="alert">
          <strong>{t('toRecoverLabel', { amount: formatRM(summary.toRecover) })}</strong>
          <span>{t('toRecoverExplain')}</span>
        </section>
      )}

      {summary.balance < 0 && (
        <section className="banner banner-warn">
          <span>{t('negativePool')}</span>
        </section>
      )}

      {summary.unallocated > 0 && (
        <section className="banner banner-info">
          <span>
            <strong>{t('unallocatedLabel', { amount: formatRM(summary.unallocated) })}</strong> — {t('unallocatedCta')}
          </span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => go({ name: 'addGoal' })}>
            {t('addGoal')}
          </button>
        </section>
      )}

      <section aria-labelledby="goals-h">
        <div className="section-head">
          <h2 id="goals-h">{t('goals')}</h2>
          <button type="button" className="btn btn-sm" onClick={() => go({ name: 'addGoal' })}>
            <IconPlus size={18} /> {t('addGoal')}
          </button>
        </div>
        {rows.length === 0 ? (
          <div className="empty">
            <p>{t('noActiveGoals')}</p>
            <button type="button" className="btn btn-primary" onClick={() => go({ name: 'addGoal' })}>
              {t('addGoal')}
            </button>
            <SignInToSyncLink />
          </div>
        ) : (
          <ol className="goal-list">
            {rows.map(({ ga, g }) => (
              <GoalCard key={g.id} goal={g} ga={ga} onOpen={() => go({ name: 'goal', id: g.id })} />
            ))}
          </ol>
        )}
        {rows.length > 1 && <p className="muted small center">{t('waterfallHint')}</p>}
      </section>

      {entry && <EntryDialog mode={{ kind: 'new', type: entry }} onClose={() => setEntry(null)} />}
      {sharing && <ShareSheet target={{ kind: 'summary' }} onClose={() => setSharing(false)} />}
    </div>
  );
}
