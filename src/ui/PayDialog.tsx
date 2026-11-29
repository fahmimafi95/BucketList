// "Tick Paid" flow: actual cost + date, live consequences via previewPayment, then paySubgoal.
import { useEffect, useId, useState } from 'react';
import { paySubgoal, previewPayment, type PaymentPreview, type UnderBudgetChoice } from '../actions';
import { useT } from '../i18n';
import { formatRM, parseRM, senToInput } from '../money';
import type { Goal, Subgoal } from '../types';
import { Choice, Field, Modal, MoneyInput, useRun } from './common';
import { todayYMD } from './format';

export function PayDialog({
  goal,
  sub,
  siblings,
  onClose,
}: {
  goal: Goal;
  sub: Subgoal;
  /** All subgoals of the same goal (any state). */
  siblings: Subgoal[];
  onClose: () => void;
}) {
  const t = useT();
  const run = useRun();
  const uid = useId();
  const [amount, setAmount] = useState(senToInput(sub.budget));
  const [date, setDate] = useState(todayYMD());
  const [underKind, setUnderKind] = useState<UnderBudgetChoice['kind'] | null>(null);
  const [targetId, setTargetId] = useState('');
  const [over, setOver] = useState<'recover' | 'buffer'>('recover');
  const [preview, setPreview] = useState<PaymentPreview | null>(null);
  const [previewErr, setPreviewErr] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const actual = parseRM(amount);
  const valid = actual !== null && actual >= 0;
  const diff = valid ? actual - sub.budget : 0;
  const unpaidOthers = siblings.filter((s) => s.id !== sub.id && !s.paid);

  useEffect(() => {
    if (!valid) {
      setPreview(null);
      return;
    }
    let live = true;
    const h = window.setTimeout(() => {
      previewPayment(sub.id, actual)
        .then((p) => {
          if (!live) return;
          setPreview(p);
          setPreviewErr(false);
        })
        .catch((e: unknown) => {
          console.error(e);
          if (live) setPreviewErr(true);
        });
    }, 120);
    return () => {
      live = false;
      window.clearTimeout(h);
    };
  }, [sub.id, actual, valid]);

  // Keep the picked target valid if siblings change.
  const unpaidKey = unpaidOthers.map((s) => s.id).join(',');
  useEffect(() => {
    if (targetId && !unpaidKey.split(',').includes(targetId)) setTargetId('');
  }, [targetId, unpaidKey]);

  const amountErr = !valid ? t('errAmount') : null;
  const dateErr = /^\d{4}-\d{2}-\d{2}$/.test(date) ? null : t('errDate');
  const underErr =
    diff < 0 && (underKind === null || (underKind === 'subgoal' && !targetId)) ? t('errChooseLeftover') : null;

  async function pay() {
    setTried(true);
    if (amountErr || dateErr || underErr || busy || actual === null) return;
    let under: UnderBudgetChoice | undefined;
    if (diff < 0) {
      under = underKind === 'subgoal' ? { kind: 'subgoal', subgoalId: targetId } : underKind === 'buffer' ? { kind: 'buffer' } : { kind: 'release' };
    }
    setBusy(true);
    const ok = await run(
      () => paySubgoal(sub.id, { actualCost: actual, date, under, over: diff > 0 ? over : undefined }),
      t('paidToast', { name: sub.name }),
    );
    setBusy(false);
    if (ok) onClose();
  }

  const leftover = -diff;
  const overBy = diff;
  const bufferCovers = Math.min(overBy, goal.buffer);

  return (
    <Modal
      title={t('payTitle', { name: sub.name })}
      onClose={onClose}
      onSubmit={pay}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t('confirmPaid')}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="form-row">
          <Field
            label={t('actualCost')}
            htmlFor={`${uid}-amt`}
            error={tried && amountErr}
            hint={t('budgetWas', { budget: formatRM(sub.budget) })}
          >
            <MoneyInput id={`${uid}-amt`} value={amount} onChange={setAmount} invalid={tried && !!amountErr} autoFocus />
          </Field>
          <Field label={t('datePaid')} htmlFor={`${uid}-date`} error={tried && dateErr}>
            <input id={`${uid}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>

        {valid && diff < 0 && (
          <fieldset className="choices">
            <legend>{t('underBudgetTitle', { amount: formatRM(leftover) })}</legend>
            <Choice
              name={`${uid}-under`}
              checked={underKind === 'subgoal'}
              disabled={unpaidOthers.length === 0}
              onSelect={() => setUnderKind('subgoal')}
              title={t('leftoverToSubgoal')}
              desc={unpaidOthers.length === 0 ? t('leftoverNoOtherSubgoal') : t('leftoverToSubgoalDesc')}
            >
              {underKind === 'subgoal' && (
                <select
                  className="input"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  aria-label={t('leftoverPick')}
                >
                  <option value="">{t('leftoverPick')}</option>
                  {unpaidOthers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({formatRM(s.budget)} → {formatRM(s.budget + leftover)})
                    </option>
                  ))}
                </select>
              )}
            </Choice>
            <Choice
              name={`${uid}-under`}
              checked={underKind === 'buffer'}
              onSelect={() => setUnderKind('buffer')}
              title={t('leftoverToBuffer')}
              desc={t('leftoverToBufferDesc', { from: formatRM(goal.buffer), to: formatRM(goal.buffer + leftover) })}
            />
            <Choice
              name={`${uid}-under`}
              checked={underKind === 'release'}
              onSelect={() => setUnderKind('release')}
              title={t('leftoverRelease')}
              desc={t('leftoverReleaseDesc')}
            />
            {tried && underErr && <small className="field-error">{underErr}</small>}
          </fieldset>
        )}

        {valid && diff > 0 && (
          <fieldset className="choices">
            <legend className="legend-warn">⚠️ {t('overBudgetTitle', { amount: formatRM(overBy) })}</legend>
            <Choice
              name={`${uid}-over`}
              checked={over === 'recover'}
              onSelect={() => setOver('recover')}
              title={t('overRecover')}
              desc={t('overRecoverDesc')}
            />
            <Choice
              name={`${uid}-over`}
              checked={over === 'buffer'}
              disabled={goal.buffer === 0}
              onSelect={() => setOver('buffer')}
              title={t('overBuffer')}
              desc={
                goal.buffer === 0
                  ? t('overBufferNone')
                  : bufferCovers < overBy
                    ? t('overBufferPartial', { covers: formatRM(bufferCovers), rest: formatRM(overBy - bufferCovers) })
                    : t('overBufferDesc', { from: formatRM(goal.buffer), to: formatRM(goal.buffer - overBy) })
              }
            />
          </fieldset>
        )}

        {preview && preview.unfunded > 0 && (
          <p className="note note-warn">{t('unfundedNote', { amount: formatRM(preview.unfunded) })}</p>
        )}
        {preview && preview.balanceAfter < 0 && (
          <p className="note note-danger">{t('poolNegativeNote', { amount: formatRM(preview.balanceAfter) })}</p>
        )}
        {preview && (
          <p className="muted small">
            {t('payPreviewLine', { allocated: formatRM(preview.allocated), after: formatRM(preview.balanceAfter) })}
          </p>
        )}
        {previewErr && <p className="muted small">{t('previewFailed')}</p>}
      </div>
    </Modal>
  );
}
