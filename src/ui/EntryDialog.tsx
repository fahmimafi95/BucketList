// Add or edit a pool entry (deposit / withdrawal / set balance). Payments: date + note only.
import { useId, useState } from 'react';
import { addEntry, updateEntry } from '../actions';
import { useT, type TKey } from '../i18n';
import { formatRM, parseRM, senToInput } from '../money';
import type { PoolEntry } from '../types';
import { Field, Modal, MoneyInput, useRun } from './common';
import { useData } from './data';
import { todayYMD } from './format';

export type NewEntryType = 'deposit' | 'withdrawal' | 'adjust';

export type EntryDialogMode = { kind: 'new'; type: NewEntryType } | { kind: 'edit'; entry: PoolEntry };

const TITLES: Record<NewEntryType, { add: TKey; edit: TKey }> = {
  deposit: { add: 'addDeposit', edit: 'editDeposit' },
  withdrawal: { add: 'addWithdrawal', edit: 'editWithdrawal' },
  adjust: { add: 'setBalance', edit: 'editAdjust' },
};

export function EntryDialog({ mode, onClose }: { mode: EntryDialogMode; onClose: () => void }) {
  const t = useT();
  const run = useRun();
  const { summary } = useData();
  const uid = useId();
  const entry = mode.kind === 'edit' ? mode.entry : null;
  const type = entry ? entry.type : mode.kind === 'new' ? mode.type : 'deposit';
  const isPayment = type === 'payment';

  const [amount, setAmount] = useState(entry ? senToInput(entry.amount) : '');
  const [date, setDate] = useState(entry?.date ?? todayYMD());
  const [note, setNote] = useState(entry?.note ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const sen = parseRM(amount);
  const amountErr =
    isPayment ? null : sen === null || sen < 0 || (type !== 'adjust' && sen === 0) ? t('errAmount') : null;
  const dateErr = /^\d{4}-\d{2}-\d{2}$/.test(date) ? null : t('errDate');

  const title =
    type === 'payment' ? t('editPayment') : entry ? t(TITLES[type].edit) : t(TITLES[type].add);

  // For a brand-new withdrawal, warn if the pool would go negative.
  const goesNegative = mode.kind === 'new' && type === 'withdrawal' && sen !== null && summary.balance - sen < 0;

  async function save() {
    setTried(true);
    if (amountErr || dateErr || busy) return;
    setBusy(true);
    const ok = await run(async () => {
      if (entry) {
        await updateEntry(entry.id, isPayment ? { date, note: note.trim() } : { amount: sen ?? 0, date, note: note.trim() });
      } else {
        await addEntry(type as NewEntryType, sen ?? 0, date, note.trim());
      }
    }, entry ? t('saved') : t('entryAdded'));
    setBusy(false);
    if (ok) onClose();
  }

  return (
    <Modal
      title={title}
      onClose={onClose}
      onSubmit={save}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {entry ? t('save') : t('add')}
          </button>
        </>
      }
    >
      <div className="form">
        {isPayment ? (
          <Field label={t('amount')} hint={t('paymentAmountLocked')}>
            <div className="readonly-value">−{formatRM(entry?.amount ?? 0)}</div>
          </Field>
        ) : (
          <Field
            label={type === 'adjust' ? t('newBalance') : t('amount')}
            htmlFor={`${uid}-amt`}
            error={tried && amountErr}
            hint={type === 'adjust' ? t('setBalanceHint', { balance: formatRM(summary.balance) }) : undefined}
          >
            <MoneyInput id={`${uid}-amt`} value={amount} onChange={setAmount} invalid={tried && !!amountErr} autoFocus />
          </Field>
        )}
        {goesNegative && <p className="note note-warn">{t('withdrawNegative', { balance: formatRM(summary.balance - (sen ?? 0)) })}</p>}
        <Field label={t('date')} htmlFor={`${uid}-date`} error={tried && dateErr}>
          <input id={`${uid}-date`} type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label={t('note')} htmlFor={`${uid}-note`}>
          <input
            id={`${uid}-note`}
            className="input"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t('notePlaceholder')}
            maxLength={140}
          />
        </Field>
      </div>
    </Modal>
  );
}
