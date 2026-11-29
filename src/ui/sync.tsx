// Account & sync UI: status indicator, Settings section (email-code sign-in), sign-in link.
import { useEffect, useId, useState } from 'react';
import { useI18n, useT, type T } from '../i18n';
import {
  resolveAccountMismatch,
  sendEmailCode,
  signOut,
  SyncError,
  syncNow,
  useSync,
  verifyEmailCode,
  type SyncState,
} from '../sync';
import { Field, Modal, useRun, useToast } from './common';
import { errMsg } from './format';
import { IconAlert, IconCloudCheck, IconCloudOff, IconSync } from './icons';
import { useNav } from './nav';

const RESEND_COOLDOWN_S = 30;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Turns a sync/auth error into a friendly sentence. */
export function describeSyncError(e: unknown, t: T, during: 'send' | 'verify' | 'sync' = 'sync'): string {
  const msg = errMsg(e);
  if (e instanceof SyncError) {
    switch (e.code) {
      case 'network':
        return t('syncErrNetwork');
      case 'invalid_code':
        return t('syncErrCode');
      case 'rate_limited':
        return t('syncErrRate');
      case 'invalid_email':
        return t('syncErrEmail');
      default:
        return t('syncErrGeneric', { msg });
    }
  }
  // Fallback for errors that are not SyncError.
  if ((typeof navigator !== 'undefined' && navigator.onLine === false) || /failed to fetch|network|load failed|offline/i.test(msg)) {
    return t('syncErrNetwork');
  }
  if (/rate|too many|429|seconds/i.test(msg)) return t('syncErrRate');
  if (during === 'verify' && /expired|invalid|otp|token|code/i.test(msg)) return t('syncErrCode');
  if (during === 'send' && /email/i.test(msg)) return t('syncErrEmail');
  return t('syncErrGeneric', { msg });
}

/** Status as shown in the UI: an account mismatch replaces the generic 'error' state. */
type ViewStatus = SyncState['status'] | 'mismatch';
const viewStatus = (s: SyncState): ViewStatus => (s.accountMismatch ? 'mismatch' : s.status);
/** The raw error text, only when it should be shown (not during an account mismatch). */
const visibleError = (s: SyncState) => (s.status === 'error' && !s.accountMismatch ? s.error : null);

function statusLabel(s: SyncState, t: T, dateTime: (iso: string) => string): string {
  if (s.accountMismatch) return t('syncMismatchShort');
  switch (s.status) {
    case 'synced':
      return s.lastSyncedAt ? t('syncSyncedAt', { time: dateTime(s.lastSyncedAt) }) : t('syncSynced');
    case 'syncing':
      return t('syncSyncing');
    case 'offline':
      return t('syncOffline');
    case 'error':
      return t('syncError');
    default:
      return '';
  }
}

function StatusIcon({ status, size = 20 }: { status: ViewStatus; size?: number }) {
  if (status === 'mismatch') return <IconAlert size={size} />;
  if (status === 'syncing')
    return (
      <span className="sync-spin" aria-hidden="true">
        <IconSync size={size} />
      </span>
    );
  if (status === 'offline') return <IconCloudOff size={size} />;
  if (status === 'error') return <IconAlert size={size} />;
  return <IconCloudCheck size={size} />;
}

/** Icon-only sync status; tapping it opens Settings. Hidden unless signed in. */
export function SyncIndicator({ className = '' }: { className?: string }) {
  const sync = useSync();
  const { t, dateTime } = useI18n();
  const { go, route } = useNav();
  if (sync.status === 'unconfigured' || sync.status === 'signed-out') return null;
  const err = visibleError(sync);
  const label = statusLabel(sync, t, dateTime) + (err ? ` — ${err}` : '');
  const vs = viewStatus(sync);
  return (
    <button
      type="button"
      className={`sync-indicator sync-${vs} ${className}`}
      title={label}
      aria-label={label}
      onClick={() => {
        if (route.name !== 'settings') go({ name: 'settings' });
      }}
    >
      <StatusIcon status={vs} />
    </button>
  );
}

/** Subtle "Sign in to sync" link for first-run / empty states only. */
export function SignInToSyncLink() {
  const sync = useSync();
  const t = useT();
  const { go } = useNav();
  if (sync.status !== 'signed-out') return null;
  return (
    <button type="button" className="btn btn-link" onClick={() => go({ name: 'settings' })}>
      ☁️ {t('signInToSync')}
    </button>
  );
}

/** Settings → "Account & sync". Renders nothing when sync is not configured. */
export function AccountSection() {
  const sync = useSync();
  const t = useT();
  if (sync.status === 'unconfigured') return null;
  return (
    <section className="card settings-group" aria-labelledby="account-h">
      <h2 id="account-h">{t('accountTitle')}</h2>
      {sync.status === 'signed-out' ? <SignInForm /> : <SignedIn sync={sync} />}
    </section>
  );
}

function SignInForm() {
  const t = useT();
  const toast = useToast();
  const uid = useId();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const remaining = Math.max(0, Math.ceil((cooldownUntil - now) / 1000));
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const h = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(h);
  }, [cooldownUntil]);

  async function send() {
    const addr = email.trim();
    if (!EMAIL_RE.test(addr)) {
      setError(t('syncErrEmail'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await sendEmailCode(addr);
      setEmail(addr);
      setStep('code');
      setCode('');
      setCooldownUntil(Date.now() + RESEND_COOLDOWN_S * 1000);
      setNow(Date.now());
      toast(t('codeSent', { email: addr }));
    } catch (e) {
      console.error(e);
      setError(describeSyncError(e, t, 'send'));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    if (!/^\d{6,8}$/.test(code)) {
      setError(t('syncErrCodeFormat'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email, code);
      toast(t('signedIn'));
    } catch (e) {
      console.error(e);
      setError(describeSyncError(e, t, 'verify'));
    } finally {
      setBusy(false);
    }
  }

  if (step === 'email') {
    return (
      <form
        className="form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <p className="muted small">{t('syncPitch')}</p>
        <Field label={t('email')} htmlFor={`${uid}-email`} error={error}>
          <input
            id={`${uid}-email`}
            className="input"
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t('emailPlaceholder')}
            aria-invalid={!!error || undefined}
          />
        </Field>
        <div className="btn-row">
          <button type="submit" className="btn btn-primary" disabled={busy || !email.trim()}>
            {busy ? t('sending') : t('sendCode')}
          </button>
        </div>
      </form>
    );
  }

  return (
    <form
      className="form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void verify();
      }}
    >
      <p className="muted small">{t('codeSentTo', { email })}</p>
      <Field label={t('code')} htmlFor={`${uid}-code`} error={error}>
        <input
          id={`${uid}-code`}
          className="input code-input"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6,8}"
          maxLength={8}
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
          placeholder="123456"
          autoFocus
          aria-invalid={!!error || undefined}
        />
      </Field>
      <div className="btn-row">
        <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>
          {busy ? t('signingIn') : t('signIn')}
        </button>
      </div>
      <div className="btn-row">
        <button type="button" className="btn btn-link" disabled={busy || remaining > 0} onClick={() => void send()}>
          {remaining > 0 ? t('resendIn', { s: remaining }) : t('resendCode')}
        </button>
        <button
          type="button"
          className="btn btn-link"
          disabled={busy}
          onClick={() => {
            setStep('email');
            setError(null);
          }}
        >
          {t('useDifferentEmail')}
        </button>
      </div>
    </form>
  );
}

function SignedIn({ sync }: { sync: SyncState }) {
  const { t, dateTime } = useI18n();
  const run = useRun();
  const toast = useToast();
  const [confirming, setConfirming] = useState(false);
  const [syncing, setSyncing] = useState(false);

  async function doSync() {
    setSyncing(true);
    try {
      await syncNow();
    } catch (e) {
      console.error(e);
      toast(describeSyncError(e, t), 'error');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <>
      <div className="account-row">
        <div className="account-email">
          <div className="muted small">{t('signedInAs')}</div>
          <strong>{sync.email ?? '—'}</strong>
        </div>
      </div>
      <div className={`sync-status-line sync-${viewStatus(sync)}`} role="status">
        <StatusIcon status={viewStatus(sync)} size={18} />
        <span>
          {statusLabel(sync, t, dateTime)}
          {visibleError(sync) && <span className="sync-error-msg">{visibleError(sync)}</span>}
        </span>
      </div>
      <div className="btn-row">
        <button
          type="button"
          className="btn btn-primary"
          disabled={syncing || sync.status === 'syncing'}
          onClick={() => void doSync()}
        >
          {syncing || sync.status === 'syncing' ? t('syncSyncing') : t('syncNow')}
        </button>
        <button type="button" className="btn" onClick={() => setConfirming(true)}>
          {t('signOut')}
        </button>
      </div>
      {confirming && (
        <SignOutDialog
          onClose={() => setConfirming(false)}
          onConfirm={async (clearLocal) => {
            if (await run(() => signOut({ clearLocal }), t('signedOut'))) setConfirming(false);
          }}
        />
      )}
    </>
  );
}

function SignOutDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (clearLocal: boolean) => Promise<void> }) {
  const t = useT();
  const uid = useId();
  const [clearLocal, setClearLocal] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      title={t('signOutTitle')}
      onClose={onClose}
      onSubmit={async () => {
        setBusy(true);
        await onConfirm(clearLocal);
        setBusy(false);
      }}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            {t('cancel')}
          </button>
          <button type="submit" className={`btn ${clearLocal ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {t('signOut')}
          </button>
        </>
      }
    >
      <p className="confirm-msg">{t('signOutMsg')}</p>
      <label className="checkbox" htmlFor={`${uid}-clear`}>
        <input id={`${uid}-clear`} type="checkbox" checked={clearLocal} onChange={(e) => setClearLocal(e.target.checked)} />
        <span>
          <strong>{t('signOutClear')}</strong>
          <small>{t('signOutClearHint')}</small>
        </span>
      </label>
    </Modal>
  );
}

/**
 * Blocking dialog shown app-wide while useSync().accountMismatch is set: this device holds data
 * from another account. The user must erase it (with a second confirm) or sign out.
 */
export function AccountMismatchDialog() {
  const sync = useSync();
  const t = useT();
  const toast = useToast();
  const [step, setStep] = useState<'choose' | 'confirm'>('choose');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!sync.accountMismatch) setStep('choose');
  }, [sync.accountMismatch]);

  if (!sync.accountMismatch) return null;
  const email = sync.email ?? '—';
  const other = sync.accountMismatch.localOwnerEmail ?? t('mismatchOtherAccount');

  async function resolve(choice: 'use-this-account' | 'sign-out') {
    setBusy(true);
    try {
      await resolveAccountMismatch(choice);
      toast(choice === 'sign-out' ? t('signedOut') : t('mismatchErased'));
    } catch (e) {
      console.error(e);
      toast(describeSyncError(e, t), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (step === 'confirm') {
    return (
      <Modal
        title={t('mismatchConfirmTitle')}
        footer={
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => setStep('choose')}>
              {t('back')}
            </button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void resolve('use-this-account')}>
              {t('mismatchErase', { email })}
            </button>
          </>
        }
      >
        <p className="note note-danger">{t('mismatchConfirmMsg', { other })}</p>
      </Modal>
    );
  }

  return (
    <Modal
      title={t('mismatchTitle')}
      footer={
        <>
          <button type="button" className="btn" disabled={busy} onClick={() => void resolve('sign-out')}>
            {t('mismatchSignOut')}
          </button>
          <button type="button" className="btn btn-danger" disabled={busy} onClick={() => setStep('confirm')}>
            {t('mismatchErase', { email })}
          </button>
        </>
      }
    >
      <p>{t('mismatchQuestion', { other, email })}</p>
      <p className="note note-warn">{t('mismatchWarning', { other })}</p>
    </Modal>
  );
}
