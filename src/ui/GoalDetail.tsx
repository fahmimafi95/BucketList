import { useEffect, useId, useMemo, useState } from 'react';
import {
  achieveGoal,
  addSubgoal,
  deleteGoal,
  deleteSubgoal,
  moveSubgoal,
  setGoalPriority,
  unpaySubgoal,
  updateGoal,
  updateSubgoal,
} from '../actions';
import type { GoalAllocation, SubgoalAllocation } from '../engine/types';
import { useI18n, useT } from '../i18n';
import { formatRM, parseRM, senToInput } from '../money';
import type { Goal, Subgoal } from '../types';
import { Choice, cssVars, Field, Modal, MoneyInput, ProgressBar, ScreenHeader, useConfirm, useRun } from './common';
import { useData } from './data';
import { clamp, pct, todayYMD } from './format';
import { bufferHeldHint, GoalForm } from './GoalForm';
import { IconDown, IconEdit, IconGrip, IconPlus, IconShare, IconTrash, IconUndo, IconUp, IconCheck } from './icons';
import { useNav } from './nav';
import { PayDialog } from './PayDialog';
import { ShareSheet } from './ShareSheet';

type Dialog =
  | { kind: 'edit' }
  | { kind: 'addSub' }
  | { kind: 'editSub'; id: string }
  | { kind: 'pay'; id: string }
  | { kind: 'achieve' }
  | { kind: 'share' };

export function GoalDetail({ id }: { id: string }) {
  const data = useData();
  const { t, leave } = useI18n();
  const nav = useNav();
  const run = useRun();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const goal = data.goals.find((g) => g.id === id);
  const ga = data.summary.goals.find((g) => g.goalId === id);
  const subs = useMemo(
    () =>
      data.subgoals
        .filter((s) => s.goalId === id)
        .sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)),
    [data.subgoals, id],
  );
  const allocById = useMemo(() => new Map((ga?.subgoals ?? []).map((a) => [a.subgoalId, a])), [ga]);

  if (!goal || goal.status !== 'active' || !ga) {
    return (
      <div className="screen">
        <ScreenHeader title={t('goalNotFoundTitle')} onBack={nav.back} />
        <div className="empty">
          <p>{t('goalNotFound')}</p>
          <button type="button" className="btn btn-primary" onClick={() => nav.replace({ name: 'home' })}>
            {t('backToDashboard')}
          </button>
        </div>
      </div>
    );
  }

  const activeCount = data.summary.goals.length;
  const dialogSub = dialog && (dialog.kind === 'editSub' || dialog.kind === 'pay') ? subs.find((s) => s.id === dialog.id) : undefined;

  async function onDeleteGoal() {
    if (!goal) return;
    const ok = await confirm({
      title: t('deleteGoalTitle', { name: goal.name }),
      message: t('deleteGoalMsg'),
      confirmLabel: t('delete'),
      danger: true,
    });
    if (!ok) return;
    if (await run(() => deleteGoal(goal.id), t('goalDeleted'))) nav.replace({ name: 'home' });
  }

  async function onDeleteSub(s: Subgoal) {
    const ok = await confirm({
      title: t('deleteSubTitle', { name: s.name }),
      message: s.paid ? t('deleteSubPaidMsg', { amount: formatRM(s.actualCost ?? s.budget) }) : t('deleteSubMsg'),
      confirmLabel: t('delete'),
      danger: true,
    });
    if (ok) await run(() => deleteSubgoal(s.id), t('deleted'));
  }

  async function onUnpay(s: Subgoal) {
    const ok = await confirm({
      title: t('unpayTitle', { name: s.name }),
      message: t('unpayMsg', { amount: formatRM(s.actualCost ?? s.budget) }),
      confirmLabel: t('markUnpaid'),
    });
    if (ok) await run(() => unpaySubgoal(s.id), t('unpaidToast'));
  }

  function move(s: Subgoal, to: number) {
    if (to < 0 || to >= subs.length) return;
    void run(() => moveSubgoal(s.id, to));
  }

  return (
    <div className="screen goal-detail" style={cssVars({ '--goal': goal.color })}>
      <ScreenHeader
        title={
          <>
            <span aria-hidden="true">{goal.emoji}</span> {goal.name}
          </>
        }
        onBack={nav.back}
        actions={
          <>
            <button type="button" className="icon-btn" onClick={() => setDialog({ kind: 'share' })} aria-label={t('shareGoal')}>
              <IconShare />
            </button>
            <button type="button" className="icon-btn" onClick={() => setDialog({ kind: 'edit' })} aria-label={t('editGoal')}>
              <IconEdit />
            </button>
          </>
        }
      />

      <section className="card goal-hero">
        <div className="goal-hero-top">
          <span className="goal-hero-emoji" aria-hidden="true">
            {goal.emoji}
          </span>
          <div>
            <div className="goal-hero-saved">
              <strong>{formatRM(ga.saved)}</strong> <span className="muted">/ {formatRM(ga.budget)}</span>
            </div>
            <div className="muted small">
              {ga.remaining > 0 ? t('remainingToGo', { amount: formatRM(ga.remaining) }) : t('fullySaved')}
            </div>
          </div>
          <div className="goal-hero-pct">{pct(ga.progress)}%</div>
        </div>
        <ProgressBar value={ga.progress} color={goal.color} size="lg" label={goal.name} />
        <div className="goal-hero-meta">
          <span className="chip">🏖️ {goal.leaveDays > 0 ? leave(goal.leaveDays) : t('noLeave')}</span>
          <PriorityControl goal={goal} count={activeCount} />
        </div>
        {goal.notes && <p className="goal-notes">{goal.notes}</p>}
      </section>

      {ga.readyToAchieve && (
        <section className="banner banner-success">
          <span>🎉 {t('readyToAchieve')}</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setDialog({ kind: 'achieve' })}>
            {t('markAchieved')}
          </button>
        </section>
      )}

      <section aria-labelledby="subs-h">
        <div className="section-head">
          <h2 id="subs-h">{t('subgoals')}</h2>
          <button type="button" className="btn btn-sm" onClick={() => setDialog({ kind: 'addSub' })}>
            <IconPlus size={18} /> {t('addSubgoal')}
          </button>
        </div>
        {subs.length > 1 && <p className="muted small">{t('fillOrderHint')}</p>}

        <ol className="sub-list">
          {subs.map((s, idx) => (
            <SubRow
              key={s.id}
              sub={s}
              alloc={allocById.get(s.id)}
              index={idx}
              count={subs.length}
              color={goal.color}
              dragging={dragId === s.id}
              dragOver={overId === s.id && dragId !== s.id}
              onDragStart={() => setDragId(s.id)}
              onDragEnd={() => {
                setDragId(null);
                setOverId(null);
              }}
              onDragOverRow={() => {
                if (dragId && overId !== s.id) setOverId(s.id);
              }}
              onDropRow={() => {
                const from = dragId;
                setDragId(null);
                setOverId(null);
                if (from && from !== s.id) void run(() => moveSubgoal(from, idx));
              }}
              isDragActive={dragId !== null}
              onUp={() => move(s, idx - 1)}
              onDown={() => move(s, idx + 1)}
              onPay={() => setDialog({ kind: 'pay', id: s.id })}
              onUnpay={() => void onUnpay(s)}
              onEdit={() => setDialog({ kind: 'editSub', id: s.id })}
              onDelete={() => void onDeleteSub(s)}
            />
          ))}
          <BufferRow ga={ga} color={goal.color} onEdit={() => setDialog({ kind: 'edit' })} />
        </ol>
        {subs.length === 0 && (
          <div className="empty">
            <p>{t('noSubgoals')}</p>
            <button type="button" className="btn btn-primary" onClick={() => setDialog({ kind: 'addSub' })}>
              {t('addSubgoal')}
            </button>
          </div>
        )}
      </section>

      <div className="goal-footer-actions">
        <button type="button" className="btn" onClick={() => setDialog({ kind: 'share' })}>
          <IconShare size={18} /> {t('shareGoal')}
        </button>
        <button type="button" className="btn btn-danger-outline" onClick={() => void onDeleteGoal()}>
          <IconTrash size={18} /> {t('deleteGoal')}
        </button>
      </div>

      {dialog?.kind === 'edit' && (
        <EditGoalDialog goal={goal} ga={ga} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'addSub' && <SubgoalDialog goalId={goal.id} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'editSub' && dialogSub && (
        <SubgoalDialog goalId={goal.id} sub={dialogSub} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'pay' && dialogSub && !dialogSub.paid && (
        <PayDialog goal={goal} sub={dialogSub} siblings={subs} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === 'achieve' && (
        <AchieveDialog
          goal={goal}
          ga={ga}
          onClose={() => setDialog(null)}
          onDone={() => nav.replace({ name: 'achieved' })}
        />
      )}
      {dialog?.kind === 'share' && <ShareSheet target={{ kind: 'goal', goalId: goal.id }} onClose={() => setDialog(null)} />}
    </div>
  );
}

function PriorityControl({ goal, count }: { goal: Goal; count: number }) {
  const t = useT();
  const run = useRun();
  const uid = useId();
  const [val, setVal] = useState(String(goal.priority));
  useEffect(() => setVal(String(goal.priority)), [goal.priority]);

  const commit = (n: number) => {
    if (!Number.isFinite(n)) {
      setVal(String(goal.priority));
      return;
    }
    const c = clamp(Math.round(n), 1, Math.max(1, count));
    setVal(String(c));
    if (c !== goal.priority) void run(() => setGoalPriority(goal.id, c));
  };

  return (
    <div className="priority-control">
      <label htmlFor={`${uid}-prio`}>{t('priority')}</label>
      <button
        type="button"
        className="icon-btn sm"
        disabled={goal.priority <= 1}
        onClick={() => commit(goal.priority - 1)}
        aria-label={t('priorityUp')}
      >
        <IconUp size={18} />
      </button>
      <input
        id={`${uid}-prio`}
        className="input prio-input"
        inputMode="numeric"
        value={val}
        onChange={(e) => setVal(e.target.value.replace(/[^\d]/g, ''))}
        onBlur={() => commit(Number(val || NaN))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit(Number(val || NaN));
          }
        }}
      />
      <button
        type="button"
        className="icon-btn sm"
        disabled={goal.priority >= count}
        onClick={() => commit(goal.priority + 1)}
        aria-label={t('priorityDown')}
      >
        <IconDown size={18} />
      </button>
      <span className="muted small">{t('ofN', { n: count })}</span>
    </div>
  );
}

interface SubRowProps {
  sub: Subgoal;
  alloc?: SubgoalAllocation;
  index: number;
  count: number;
  color: string;
  dragging: boolean;
  dragOver: boolean;
  isDragActive: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onDragOverRow: () => void;
  onDropRow: () => void;
  onUp: () => void;
  onDown: () => void;
  onPay: () => void;
  onUnpay: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

function SubRow(p: SubRowProps) {
  const { t, date } = useI18n();
  const { sub, alloc } = p;
  const progress = alloc?.progress ?? (sub.paid ? 1 : 0);
  const allocated = alloc?.allocated ?? 0;
  const actual = sub.actualCost ?? sub.budget;
  const planned = sub.originalBudget ?? sub.budget;
  const overBy = sub.paid ? actual - planned : 0;

  return (
    <li
      className={`sub-row${sub.paid ? ' paid' : ''}${p.dragging ? ' dragging' : ''}${p.dragOver ? ' drag-over' : ''}`}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', sub.id);
        p.onDragStart();
      }}
      onDragEnd={p.onDragEnd}
      onDragOver={(e) => {
        if (!p.isDragActive) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        p.onDragOverRow();
      }}
      onDrop={(e) => {
        e.preventDefault();
        p.onDropRow();
      }}
    >
      <div className="sub-main">
        <span className="drag-handle" title={t('dragToReorder')} aria-hidden="true">
          <IconGrip size={18} />
        </span>
        <div className="sub-body">
          <div className="sub-title">
            <span className="sub-order">{p.index + 1}.</span>
            <span className="sub-name">{sub.name}</span>
            {sub.paid && <span className="chip chip-success">✓ {t('paid')}</span>}
          </div>
          {sub.paid ? (
            <div className="sub-amounts">
              {planned !== actual
                ? t('paidLine', { actual: formatRM(actual), budget: formatRM(planned) })
                : t('paidLineExact', { actual: formatRM(actual) })}
              {sub.paidAt && <span className="muted"> · {date(sub.paidAt)}</span>}
              {overBy > 0 && <span className="text-danger"> · {t('overBy', { amount: formatRM(overBy) })}</span>}
            </div>
          ) : (
            <div className="sub-amounts">
              <strong>{formatRM(allocated)}</strong> / {formatRM(sub.budget)} · {pct(progress)}%
            </div>
          )}
          <ProgressBar value={progress} color={p.color} size="sm" label={sub.name} />
          {sub.notes && <p className="sub-notes">{sub.notes}</p>}
        </div>
      </div>
      <div className="sub-actions">
        {sub.paid ? (
          <button type="button" className="btn btn-sm" onClick={p.onUnpay}>
            <IconUndo size={16} /> {t('markUnpaid')}
          </button>
        ) : (
          <button type="button" className="btn btn-sm btn-primary" onClick={p.onPay}>
            <IconCheck size={16} /> {t('markPaid')}
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="icon-btn sm" onClick={p.onUp} disabled={p.index === 0} aria-label={t('moveUp')}>
          <IconUp size={18} />
        </button>
        <button type="button" className="icon-btn sm" onClick={p.onDown} disabled={p.index >= p.count - 1} aria-label={t('moveDown')}>
          <IconDown size={18} />
        </button>
        <button type="button" className="icon-btn sm" onClick={p.onEdit} aria-label={t('edit')}>
          <IconEdit size={18} />
        </button>
        <button type="button" className="icon-btn sm danger" onClick={p.onDelete} aria-label={t('delete')}>
          <IconTrash size={18} />
        </button>
      </div>
    </li>
  );
}

function BufferRow({ ga, color, onEdit }: { ga: GoalAllocation; color: string; onEdit: () => void }) {
  const t = useT();
  const progress = ga.bufferBudget > 0 ? ga.bufferAllocated / ga.bufferBudget : 0;
  return (
    <li className="sub-row buffer-row">
      <div className="sub-main">
        <span className="drag-handle placeholder" aria-hidden="true" />
        <div className="sub-body">
          <div className="sub-title">
            <span className="sub-name">🧺 {t('buffer')}</span>
            <span className="muted small">{t('fillsLast')}</span>
          </div>
          {ga.bufferBudget > 0 ? (
            <>
              <div className="sub-amounts">
                <strong>{formatRM(ga.bufferAllocated)}</strong> / {formatRM(ga.bufferBudget)} · {pct(progress)}%
              </div>
              <ProgressBar value={progress} color={color} size="sm" label={t('buffer')} />
            </>
          ) : (
            <div className="sub-amounts muted">{t('noBuffer')}</div>
          )}
        </div>
        <button type="button" className="icon-btn sm" onClick={onEdit} aria-label={t('editBuffer')}>
          <IconEdit size={18} />
        </button>
      </div>
    </li>
  );
}

function EditGoalDialog({ goal, ga, onClose }: { goal: Goal; ga: GoalAllocation; onClose: () => void }) {
  const t = useT();
  const run = useRun();
  const formId = useId();
  return (
    <Modal
      title={t('editGoal')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" form={formId} className="btn btn-primary">
            {t('save')}
          </button>
        </>
      }
    >
      <GoalForm
        formId={formId}
        hideActions
        initial={goal}
        submitLabel={t('save')}
        onCancel={onClose}
        bufferHint={bufferHeldHint(t, ga.bufferAllocated, ga.bufferBudget)}
        onSubmit={async (input) => {
          if (await run(() => updateGoal(goal.id, input), t('saved'))) onClose();
        }}
      />
    </Modal>
  );
}

function SubgoalDialog({ goalId, sub, onClose }: { goalId: string; sub?: Subgoal; onClose: () => void }) {
  const t = useT();
  const run = useRun();
  const uid = useId();
  const [name, setName] = useState(sub?.name ?? '');
  const [budget, setBudget] = useState(sub ? senToInput(sub.budget) : '');
  const [notes, setNotes] = useState(sub?.notes ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const paid = !!sub?.paid;

  const sen = parseRM(budget);
  const nameErr = name.trim() ? null : t('errNameRequired');
  const budgetErr = paid ? null : sen === null || sen < 0 ? t('errAmount') : null;

  async function save() {
    setTried(true);
    if (nameErr || budgetErr || busy) return;
    setBusy(true);
    const ok = await run(async () => {
      if (sub) {
        await updateSubgoal(sub.id, paid ? { name: name.trim(), notes: notes.trim() } : { name: name.trim(), budget: sen ?? 0, notes: notes.trim() });
      } else {
        await addSubgoal(goalId, { name: name.trim(), budget: sen ?? 0, notes: notes.trim() });
      }
    }, sub ? t('saved') : t('subgoalAdded'));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal
      title={sub ? t('editSubgoal') : t('addSubgoal')}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {sub ? t('save') : t('add')}
          </button>
        </>
      }
    >
      <div className="form">
        <Field label={t('subgoalName')} htmlFor={`${uid}-name`} error={tried && nameErr}>
          <input
            id={`${uid}-name`}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t('subgoalNamePlaceholder')}
            maxLength={80}
            autoFocus
            aria-invalid={(tried && !!nameErr) || undefined}
          />
        </Field>
        <Field
          label={t('budget')}
          htmlFor={`${uid}-budget`}
          error={tried && budgetErr}
          hint={paid ? t('paidBudgetLocked') : undefined}
        >
          <MoneyInput id={`${uid}-budget`} value={budget} onChange={setBudget} invalid={tried && !!budgetErr} disabled={paid} />
        </Field>
        <Field label={t('notes')} htmlFor={`${uid}-notes`}>
          <textarea
            id={`${uid}-notes`}
            className="input textarea"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={t('notesPlaceholder')}
          />
        </Field>
      </div>
    </Modal>
  );
}

function AchieveDialog({
  goal,
  ga,
  onClose,
  onDone,
}: {
  goal: Goal;
  ga: GoalAllocation;
  onClose: () => void;
  onDone: () => void;
}) {
  const t = useT();
  const run = useRun();
  const uid = useId();
  const hasBuffer = goal.buffer > 0;
  const [action, setAction] = useState<'spend' | 'release' | null>(hasBuffer ? null : 'release');
  const [date, setDate] = useState(todayYMD());
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setTried(true);
    if (!action || busy || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    setBusy(true);
    const ok = await run(() => achieveGoal(goal.id, action, date), t('achievedToast', { name: goal.name }));
    setBusy(false);
    if (ok) {
      onClose();
      onDone();
    }
  }

  return (
    <Modal
      title={t('achieveTitle', { name: `${goal.emoji} ${goal.name}` })}
      onClose={onClose}
      onSubmit={submit}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t('markAchieved')}
          </button>
        </>
      }
    >
      <div className="form">
        <p>{t('achieveIntro', { amount: formatRM(ga.budget) })}</p>
        {hasBuffer && (
          <fieldset className="choices">
            <legend>{t('achieveBufferQ', { amount: formatRM(goal.buffer) })}</legend>
            <Choice
              name={`${uid}-buf`}
              checked={action === 'spend'}
              onSelect={() => setAction('spend')}
              title={t('bufferSpend')}
              desc={t('bufferSpendDesc')}
            />
            <Choice
              name={`${uid}-buf`}
              checked={action === 'release'}
              onSelect={() => setAction('release')}
              title={t('bufferRelease')}
              desc={t('bufferReleaseDesc')}
            />
            {tried && !action && <small className="field-error">{t('errChooseOne')}</small>}
          </fieldset>
        )}
        <Field label={t('dateAchieved')} htmlFor={`${uid}-date`}>
          <input id={`${uid}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
