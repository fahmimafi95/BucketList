import { addGoal } from '../actions';
import { useT } from '../i18n';
import { ScreenHeader, useRun } from './common';
import { useData } from './data';
import { emptyGoal, GoalForm } from './GoalForm';
import { useNav } from './nav';

export function AddGoal() {
  const t = useT();
  const nav = useNav();
  const run = useRun();
  const { summary } = useData();

  return (
    <div className="screen">
      <ScreenHeader title={t('newGoal')} onBack={nav.back} />
      <div className="card">
        <GoalForm
          initial={emptyGoal(summary.goals.length)}
          submitLabel={t('createGoal')}
          onCancel={nav.back}
          onSubmit={async (input) => {
            let id = '';
            const ok = await run(async () => {
              id = await addGoal(input);
            }, t('goalCreated'));
            if (ok && id) nav.replace({ name: 'goal', id });
          }}
        />
      </div>
      <p className="muted small center">{t('newGoalHint')}</p>
    </div>
  );
}
