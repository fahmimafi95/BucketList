// Shared building blocks: Modal, Toast, Confirm, progress bar, form fields.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react';
import { useT } from '../i18n';
import { errMsg } from './format';
import { IconBack, IconClose } from './icons';

/** Lets us pass CSS custom properties through `style`. */
export const cssVars = (vars: Record<string, string>) => vars as CSSProperties;

// ---------- Modal (native <dialog>, bottom sheet on phones) ----------

interface ModalProps {
  title: ReactNode;
  /** Omit to make the dialog blocking (no close button; Escape and backdrop do nothing). */
  onClose?: () => void;
  children: ReactNode;
  footer?: ReactNode;
  /** When set, body + footer are wrapped in a <form> so Enter submits. */
  onSubmit?: () => void;
}

export function Modal({ title, onClose, children, footer, onSubmit }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);
  const titleId = useId();
  const t = useT();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) {
      try {
        d.showModal();
      } catch {
        d.setAttribute('open', '');
      }
    }
    return () => {
      if (d.open) d.close();
    };
  }, []);

  const inner = (
    <>
      <div className="modal-body">{children}</div>
      {footer && <footer className="modal-foot">{footer}</footer>}
    </>
  );

  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose?.();
      }}
      onMouseDown={(e) => {
        downOnBackdrop.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (downOnBackdrop.current && e.target === e.currentTarget) onClose?.();
        downOnBackdrop.current = false;
      }}
    >
      <div className="modal-card">
        <header className="modal-head">
          <h2 id={titleId}>{title}</h2>
          {onClose && (
            <button type="button" className="icon-btn" onClick={onClose} aria-label={t('close')}>
              <IconClose />
            </button>
          )}
        </header>
        {onSubmit ? (
          <form
            className="modal-form"
            noValidate
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            {inner}
          </form>
        ) : (
          inner
        )}
      </div>
    </dialog>
  );
}

// ---------- Toast (uses the Popover API so it shows above open dialogs) ----------

type ToastKind = 'ok' | 'error';
type ToastFn = (msg: string, kind?: ToastKind) => void;
const ToastCtx = createContext<ToastFn>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ id: number; msg: string; kind: ToastKind } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const show = useCallback<ToastFn>((msg, kind = 'ok') => setToast({ id: Date.now() + Math.random(), msg, kind }), []);

  useEffect(() => {
    const el = ref.current as (HTMLDivElement & { showPopover?: () => void; hidePopover?: () => void }) | null;
    if (!el) return;
    try {
      if (el.matches(':popover-open')) el.hidePopover?.();
      if (toast) el.showPopover?.();
    } catch {
      /* Popover API unsupported — element is shown via CSS instead */
    }
    if (!toast) return;
    const h = window.setTimeout(() => setToast(null), toast.kind === 'error' ? 4500 : 2600);
    return () => window.clearTimeout(h);
  }, [toast]);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div ref={ref} popover="manual" className={`toast ${toast?.kind ?? ''}`} role="status" aria-live="polite">
        {toast?.msg ?? ''}
      </div>
    </ToastCtx.Provider>
  );
}

/** Runs an async action; on failure shows an error toast instead of failing silently. Returns success. */
export function useRun() {
  const toast = useToast();
  const t = useT();
  return useCallback(
    async (fn: () => Promise<unknown>, okMsg?: string): Promise<boolean> => {
      try {
        await fn();
        if (okMsg) toast(okMsg);
        return true;
      } catch (e) {
        console.error(e);
        toast(t('errorAction', { msg: errMsg(e) }), 'error');
        return false;
      }
    },
    [toast, t],
  );
}

// ---------- Confirm ----------

export interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}
type ConfirmFn = (o: ConfirmOptions) => Promise<boolean>;
const ConfirmCtx = createContext<ConfirmFn>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  const t = useT();
  const confirm = useCallback<ConfirmFn>((o) => new Promise<boolean>((resolve) => setState({ ...o, resolve })), []);
  const done = (v: boolean) => {
    state?.resolve(v);
    setState(null);
  };
  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {state && (
        <Modal
          title={state.title}
          onClose={() => done(false)}
          footer={
            <>
              <button type="button" className="btn" onClick={() => done(false)}>
                {t('cancel')}
              </button>
              <button
                type="button"
                className={`btn ${state.danger ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => done(true)}
                autoFocus
              >
                {state.confirmLabel ?? t('ok')}
              </button>
            </>
          }
        >
          {state.message && <div className="confirm-msg">{state.message}</div>}
        </Modal>
      )}
    </ConfirmCtx.Provider>
  );
}

// ---------- Display ----------

export function ProgressBar({
  value,
  color,
  size = 'md',
  label,
}: {
  value: number;
  color?: string;
  size?: 'sm' | 'md' | 'lg';
  label?: string;
}) {
  const p = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  return (
    <div
      className={`progress progress-${size}`}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(p * 100)}
      aria-label={label}
    >
      <div className="progress-fill" style={{ width: `${p * 100}%`, ...(color ? { background: color } : {}) }} />
    </div>
  );
}

// ---------- Form fields ----------

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className="field">
      <label className="field-label" htmlFor={htmlFor}>
        {label}
      </label>
      {children}
      {error ? <small className="field-error">{error}</small> : hint ? <small className="field-hint">{hint}</small> : null}
    </div>
  );
}

export function MoneyInput({
  id,
  value,
  onChange,
  invalid,
  disabled,
  autoFocus,
  placeholder,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  return (
    <div className={`money-input${invalid ? ' invalid' : ''}${disabled ? ' disabled' : ''}`}>
      <span aria-hidden="true">RM</span>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        placeholder={placeholder ?? '0'}
        disabled={disabled}
        autoFocus={autoFocus}
        aria-invalid={invalid || undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

export function Segmented<V extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: V;
  options: { value: V; label: ReactNode }[];
  onChange: (v: V) => void;
  label: string;
}) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={o.value === value ? 'on' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Radio "card" used for the pay-flow choices. */
export function Choice({
  name,
  checked,
  disabled,
  onSelect,
  title,
  desc,
  children,
}: {
  name: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: () => void;
  title: ReactNode;
  desc?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <label className={`choice${checked ? ' on' : ''}${disabled ? ' disabled' : ''}`}>
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onSelect} />
      <span className="choice-text">
        <strong>{title}</strong>
        {desc && <small>{desc}</small>}
        {children}
      </span>
    </label>
  );
}

export function ScreenHeader({
  title,
  onBack,
  actions,
}: {
  title: ReactNode;
  onBack?: () => void;
  actions?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="screen-head">
      {onBack && (
        <button type="button" className="icon-btn" onClick={onBack} aria-label={t('back')}>
          <IconBack />
        </button>
      )}
      <h1>{title}</h1>
      {actions && <div className="screen-head-actions">{actions}</div>}
    </header>
  );
}
