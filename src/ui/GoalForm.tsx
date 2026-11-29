import { useId, useState } from 'react';
import type { GoalInput } from '../actions';
import { useT } from '../i18n';
import { formatRM, parseRM, senToInput } from '../money';
import { Field, MoneyInput } from './common';
import { parseNonNegative } from './format';

export const EMOJIS = [
  '🎯', '🏠', '🏡', '✈️', '🏖️', '⛰️', '🌴', '🧳', '🚗', '🏍️',
  '👶', '🍼', '💍', '🎓', '📚', '💻', '📱', '🎮', '📷', '🚲',
  '🏥', '🎁', '🕌', '🕋', '🛋️', '🛠️', '🐱', '👗', '🍽️', '🎉',
];

export const COLORS = [
  '#0f766e', '#2563eb', '#7c3aed', '#db2777', '#dc2626',
  '#ea580c', '#ca8a04', '#16a34a', '#0891b2', '#475569',
];

export const emptyGoal = (colorIndex = 0): GoalInput => ({
  name: '',
  emoji: '🎯',
  color: COLORS[colorIndex % COLORS.length],
  leaveDays: 0,
  buffer: 0,
  notes: '',
});

interface Props {
  initial: GoalInput;
  submitLabel: string;
  onSubmit: (input: GoalInput) => void | Promise<void>;
  onCancel: () => void;
  /** Render without its own action buttons (Modal provides a footer that submits `formId`). */
  formId?: string;
  hideActions?: boolean;
  bufferHint?: string;
}

export function GoalForm({ initial, submitLabel, onSubmit, onCancel, formId, hideActions, bufferHint }: Props) {
  const t = useT();
  const uid = useId();
  const [name, setName] = useState(initial.name);
  const [emoji, setEmoji] = useState(initial.emoji);
  const [color, setColor] = useState(initial.color);
  const [leave, setLeave] = useState(initial.leaveDays ? String(initial.leaveDays) : '');
  const [buffer, setBuffer] = useState(initial.buffer ? senToInput(initial.buffer) : '');
  const [notes, setNotes] = useState(initial.notes);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);

  const leaveVal = parseNonNegative(leave);
  const bufferVal = buffer.trim() === '' ? 0 : parseRM(buffer);
  const nameErr = name.trim() === '' ? t('errNameRequired') : null;
  const leaveErr = leaveVal === null ? t('errNumber') : null;
  const bufferErr = bufferVal === null || bufferVal < 0 ? t('errAmount') : null;

  async function submit() {
    setTried(true);
    if (nameErr || leaveErr || bufferErr || busy) return;
    setBusy(true);
    try {
      await onSubmit({
        name: name.trim(),
        emoji: emoji.trim() || '🎯',
        color,
        leaveDays: leaveVal ?? 0,
        buffer: bufferVal ?? 0,
        notes: notes.trim(),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      id={formId}
      className="form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <Field label={t('goalName')} htmlFor={`${uid}-name`} error={tried && nameErr}>
        <input
          id={`${uid}-name`}
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('goalNamePlaceholder')}
          maxLength={80}
          autoFocus={!initial.name}
          aria-invalid={(tried && !!nameErr) || undefined}
        />
      </Field>

      <Field label={t('emoji')} htmlFor={`${uid}-emoji`}>
        <div className="emoji-grid" role="group" aria-label={t('emoji')}>
          {EMOJIS.map((e) => (
            <button
              key={e}
              type="button"
              className={`emoji-btn${emoji === e ? ' on' : ''}`}
              aria-pressed={emoji === e}
              onClick={() => setEmoji(e)}
            >
              {e}
            </button>
          ))}
        </div>
        <div className="emoji-custom">
          <span className="emoji-preview" aria-hidden="true">
            {emoji || '🎯'}
          </span>
          <input
            id={`${uid}-emoji`}
            className="input"
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            placeholder={t('emojiCustom')}
            maxLength={16}
          />
        </div>
      </Field>

      <Field label={t('colour')}>
        <div className="swatches" role="radiogroup" aria-label={t('colour')}>
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={color === c}
              aria-label={c}
              className={`swatch${color === c ? ' on' : ''}`}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </Field>

      <div className="form-row">
        <Field label={t('leaveDaysNeeded')} htmlFor={`${uid}-leave`} error={tried && leaveErr}>
          <input
            id={`${uid}-leave`}
            className="input"
            inputMode="decimal"
            value={leave}
            onChange={(e) => setLeave(e.target.value)}
            placeholder="0"
            aria-invalid={(tried && !!leaveErr) || undefined}
          />
        </Field>
        <Field
          label={t('buffer')}
          htmlFor={`${uid}-buffer`}
          error={tried && bufferErr}
          hint={bufferHint ?? t('bufferHint')}
        >
          <MoneyInput id={`${uid}-buffer`} value={buffer} onChange={setBuffer} invalid={tried && !!bufferErr} />
        </Field>
      </div>

      <Field label={t('notes')} htmlFor={`${uid}-notes`}>
        <textarea
          id={`${uid}-notes`}
          className="input textarea"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder={t('notesPlaceholder')}
        />
      </Field>

      {!hideActions && (
        <div className="form-actions">
          <button type="button" className="btn" onClick={onCancel}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {submitLabel}
          </button>
        </div>
      )}
    </form>
  );
}

/** Shown under the buffer field in "edit goal" so the user sees what the buffer currently holds. */
export function bufferHeldHint(t: ReturnType<typeof useT>, allocated: number, budget: number) {
  return t('bufferHeld', { saved: formatRM(allocated), budget: formatRM(budget) });
}
