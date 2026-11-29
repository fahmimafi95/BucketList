import { useState } from 'react';
import { deleteEntry } from '../actions';
import { useI18n } from '../i18n';
import { formatRM } from '../money';
import type { PoolEntry } from '../types';
import { useConfirm, useRun } from './common';
import { QuickActions } from './Dashboard';
import { useData } from './data';
import { EntryDialog, type EntryDialogMode } from './EntryDialog';
import { IconEdit, IconTrash } from './icons';

const ICONS: Record<PoolEntry['type'], string> = {
  deposit: '💰',
  withdrawal: '💸',
  adjust: '⚖️',
  payment: '✅',
};

export function History() {
  const { entries, subgoals, goals } = useData();
  const { t, date } = useI18n();
  const run = useRun();
  const confirm = useConfirm();
  const [dialog, setDialog] = useState<EntryDialogMode | null>(null);

  const typeLabel = (e: PoolEntry) =>
    e.type === 'deposit'
      ? t('entryDeposit')
      : e.type === 'withdrawal'
        ? t('entryWithdrawal')
        : e.type === 'adjust'
          ? t('entryAdjust')
          : e.isBufferPayment
            ? t('entryBufferPayment')
            : t('entryPayment');

  const amountText = (e: PoolEntry) =>
    e.type === 'deposit' ? `+${formatRM(e.amount)}` : e.type === 'adjust' ? `= ${formatRM(e.amount)}` : `−${formatRM(e.amount)}`;

  async function onDelete(e: PoolEntry) {
    let message: string;
    let title = t('deleteEntryTitle');
    if (e.type === 'payment' && e.subgoalId) {
      const sub = subgoals.find((s) => s.id === e.subgoalId);
      title = t('deletePaymentTitle');
      message = t('deletePaymentMsg', { name: sub?.name ?? e.note, amount: formatRM(e.amount) });
    } else if (e.type === 'payment' && e.isBufferPayment) {
      const goal = goals.find((g) => g.id === e.goalId);
      title = t('deletePaymentTitle');
      message = t('deleteBufferPaymentMsg', { name: goal?.name ?? e.note, amount: formatRM(e.amount) });
    } else {
      message = t('deleteEntryMsg', { what: typeLabel(e), amount: formatRM(e.amount) });
    }
    const ok = await confirm({ title, message, confirmLabel: t('delete'), danger: true });
    if (ok) await run(() => deleteEntry(e.id), t('deleted'));
  }

  return (
    <div className="screen">
      <header className="screen-head">
        <h1>{t('historyTitle')}</h1>
      </header>
      <QuickActions onEntry={(type) => setDialog({ kind: 'new', type })} />

      {entries.length === 0 ? (
        <div className="empty">
          <p>{t('historyEmpty')}</p>
        </div>
      ) : (
        <ul className="entry-list">
          {entries.map((e) => (
            <li key={e.id} className="entry-row">
              <span className={`entry-icon entry-${e.type}`} aria-hidden="true">
                {ICONS[e.type]}
              </span>
              <div className="entry-body">
                <div className="entry-title">{e.type === 'payment' && e.note ? e.note : typeLabel(e)}</div>
                <div className="entry-sub muted small">
                  {date(e.date)}
                  {e.type !== 'payment' && e.note ? ` · ${e.note}` : e.type === 'payment' ? ` · ${typeLabel(e)}` : ''}
                </div>
              </div>
              <div className={`entry-amount amount-${e.type}`}>{amountText(e)}</div>
              <div className="entry-actions">
                <button type="button" className="icon-btn sm" onClick={() => setDialog({ kind: 'edit', entry: e })} aria-label={t('edit')}>
                  <IconEdit size={18} />
                </button>
                <button type="button" className="icon-btn sm danger" onClick={() => void onDelete(e)} aria-label={t('delete')}>
                  <IconTrash size={18} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {dialog && <EntryDialog mode={dialog} onClose={() => setDialog(null)} />}
    </div>
  );
}
