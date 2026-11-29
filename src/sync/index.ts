// Sync module CONTRACT (Milestone 2). Local IndexedDB (src/db.ts) stays the source the UI reads from;
// this module mirrors it to Supabase. Nothing here ever blocks the UI on the network.
//
// Layout: engine.ts (push/pull/merge, testable), runner.ts (no overlapping syncs), storage.ts
// (per-user cursors in localStorage), supabaseTransport.ts (loaded lazily, only when configured).
import { useSyncExternalStore } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_ANON_KEY, SUPABASE_URL } from '../config';
import { claimLocalData, resetCursors, syncOnce, watchLocalChanges, wipeLocalFor } from './engine';
import { createSerialRunner } from './runner';
import { getLocalOwner, loadUserState } from './storage';
import { isNetworkError, type Transport } from './types';

export type SyncStatus =
  | 'unconfigured' // src/config.ts has no Supabase project yet → app is local-only
  | 'signed-out'
  | 'syncing'
  | 'synced'
  | 'offline'      // signed in but no network; changes are queued locally
  | 'error';

export interface SyncState {
  status: SyncStatus;
  email: string | null;       // signed-in user's email
  lastSyncedAt: string | null; // ISO
  error: string | null;
  /**
   * Set when the signed-in account differs from the account whose data is on this device.
   * Nothing is synced (the other account's data is never uploaded) until the UI calls
   * resolveAccountMismatch(). status is 'error' meanwhile.
   */
  accountMismatch?: { localOwnerEmail: string | null } | null;
}

export type SyncErrorCode = 'network' | 'invalid_code' | 'rate_limited' | 'invalid_email' | 'unknown';

/** Error thrown by sendEmailCode / verifyEmailCode / syncNow. */
export class SyncError extends Error {
  readonly code: SyncErrorCode;
  constructor(code: SyncErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SyncError';
    this.code = code;
  }
}

/** True when src/config.ts has a Supabase URL and key. */
export const syncConfigured: boolean = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const DEBOUNCE_MS = 2_000;
const INTERVAL_MS = 5 * 60_000;

// ---------- tiny store for useSync() ----------

let state: SyncState = {
  status: syncConfigured ? 'signed-out' : 'unconfigured',
  email: null,
  lastSyncedAt: null,
  error: null,
  accountMismatch: null,
};
const listeners = new Set<() => void>();
function setState(patch: Partial<SyncState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = () => state;

/** React hook: live SyncState. */
export function useSync(): SyncState {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
/** Current SyncState (non-React). */
export function getSyncState(): SyncState {
  return state;
}

// ---------- error mapping ----------

function toSyncError(e: unknown, during: 'send' | 'verify' | 'sync'): SyncError {
  if (e instanceof SyncError) return e;
  if (isNetworkError(e)) return new SyncError('network', 'No network connection (offline)', { cause: e });
  const err = (e ?? {}) as { message?: string; code?: string; status?: number };
  const msg = err.message || String(e);
  const code = err.code ?? '';
  if (err.status === 429 || /rate_limit|rate limit|too many/i.test(code + ' ' + msg)) {
    return new SyncError('rate_limited', 'Too many attempts (rate limit). Please wait a minute and try again.', { cause: e });
  }
  if (during === 'send' && (code === 'email_address_invalid' || code === 'validation_failed' || /email.*invalid|invalid.*email/i.test(msg))) {
    return new SyncError('invalid_email', 'That email address is not valid', { cause: e });
  }
  if (during === 'verify' && (code === 'otp_expired' || code === 'invalid_credentials' || err.status === 401 || err.status === 403 || /expired|invalid/i.test(msg))) {
    return new SyncError('invalid_code', 'The code is wrong or has expired', { cause: e });
  }
  return new SyncError('unknown', msg, { cause: e });
}

// ---------- Supabase client (lazy) ----------

let supa: Promise<{ client: SupabaseClient; transport: Transport }> | null = null;
function getSupabase() {
  if (!syncConfigured) return Promise.reject(new SyncError('unknown', 'Sync is not set up'));
  supa ??= import('./supabaseTransport').then((m) => {
    const client = m.createSupabase(SUPABASE_URL, SUPABASE_ANON_KEY);
    return { client, transport: m.supabaseTransport(client) };
  });
  return supa;
}

// ---------- session ----------

let user: { id: string; email: string | null } | null = null;

/** Updates `user` and the visible state from a session. Returns true when the signed-in user changed. */
function applySession(session: Session | null): boolean {
  const next = session?.user ? { id: session.user.id, email: session.user.email ?? null } : null;
  const changed = next?.id !== user?.id;
  user = next;
  if (!next) {
    setState({ status: 'signed-out', email: null, lastSyncedAt: null, error: null, accountMismatch: null });
  } else if (changed) {
    setState({ status: 'syncing', email: next.email, lastSyncedAt: loadUserState(next.id).lastSyncedAt, error: null, accountMismatch: null });
  }
  return changed;
}

const online = () => typeof navigator === 'undefined' || navigator.onLine !== false;

// ---------- the sync job ----------

async function job(): Promise<void> {
  const u = user;
  if (!u) return;
  if (!online()) {
    setState({ status: 'offline', error: null });
    throw new SyncError('network', 'No network connection (offline)');
  }
  const claim = await claimLocalData(u);
  if (claim === 'mismatch') {
    const owner = getLocalOwner();
    setState({
      status: 'error',
      error: 'This device holds data from another account. Choose what to do in Settings.',
      accountMismatch: { localOwnerEmail: owner?.email ?? null },
    });
    return;
  }
  setState({ status: 'syncing', error: null, accountMismatch: null });
  try {
    const { transport } = await getSupabase();
    await syncOnce(transport, u.id);
    if (user?.id === u.id) setState({ status: 'synced', error: null, lastSyncedAt: loadUserState(u.id).lastSyncedAt });
  } catch (e) {
    const err = toSyncError(e, 'sync');
    if (user?.id === u.id) setState({ status: err.code === 'network' ? 'offline' : 'error', error: err.message });
    throw err;
  }
}

const runner = createSerialRunner(job);

/** Syncs now (push, then pull). Concurrent calls share one follow-up run. Rejects with SyncError on failure. */
export async function syncNow(): Promise<void> {
  if (!syncConfigured || !user) return;
  return runner.run();
}
/** Background trigger: same as syncNow but never rejects (status already shows the problem). */
function trigger() {
  syncNow().catch(() => { /* reflected in status */ });
}

// ---------- startup & triggers ----------

let started = false;
let debounce: ReturnType<typeof setTimeout> | undefined;

/** Call once at startup (main.tsx). Restores the session, then syncs on: sign-in, app start,
 *  coming back online, tab becoming visible, local data changes (debounced ~2s) and every 5 min. */
export function startSync(): void {
  if (!syncConfigured || started) return;
  started = true;

  getSupabase()
    .then(({ client }) => {
      // Fires INITIAL_SESSION once the stored session is restored (or an OAuth ?code= redirect is exchanged).
      client.auth.onAuthStateChange((event, session) => {
        // Defer: calling other supabase methods inside this callback can deadlock auth-js.
        setTimeout(() => {
          const changed = applySession(session);
          if (session && (changed || event === 'INITIAL_SESSION')) trigger();
        }, 0);
      });
    })
    .catch((e) => setState({ status: 'error', error: toSyncError(e, 'sync').message }));

  if (typeof window !== 'undefined') {
    window.addEventListener('online', trigger);
    window.addEventListener('offline', () => {
      if (user) setState({ status: 'offline' });
    });
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') trigger();
    });
  }
  setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') trigger();
  }, INTERVAL_MS);

  watchLocalChanges(() => {
    if (!user) return;
    clearTimeout(debounce);
    debounce = setTimeout(trigger, DEBOUNCE_MS);
  });
}

// ---------- auth ----------

const redirectUrl = () => location.origin + import.meta.env.BASE_URL;

/** Sends a 6-digit sign-in code to the email address. */
export async function sendEmailCode(email: string): Promise<void> {
  try {
    const { client } = await getSupabase();
    const { error } = await client.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, emailRedirectTo: redirectUrl() },
    });
    if (error) throw error;
  } catch (e) {
    throw toSyncError(e, 'send');
  }
}

/** Verifies the code and signs in; triggers a full sync. Resolves once the session is set (status has left 'signed-out'). */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  let session: Session | null;
  try {
    const { client } = await getSupabase();
    const { data, error } = await client.auth.verifyOtp({ email: email.trim(), token: code.replace(/\s/g, ''), type: 'email' });
    if (error) throw error;
    session = data.session;
    if (!session) throw new SyncError('invalid_code', 'The code is wrong or has expired');
  } catch (e) {
    throw toSyncError(e, 'verify');
  }
  applySession(session);
  trigger();
}

/** Redirect-based Google sign-in (returns to the app). Not enabled in the owner's project (email code only). */
export async function signInWithGoogle(): Promise<void> {
  try {
    const { client } = await getSupabase();
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirectUrl() } });
    if (error) throw error;
  } catch (e) {
    throw toSyncError(e, 'send');
  }
}

/** Signs out (this device only). Local data stays on the device unless `clearLocal` is true. */
export async function signOut(opts?: { clearLocal?: boolean }): Promise<void> {
  clearTimeout(debounce);
  await runner.idle();
  if (syncConfigured) {
    try {
      const { client } = await getSupabase();
      // scope 'local': works offline and does not sign out the owner's other devices.
      await client.auth.signOut({ scope: 'local' });
    } catch { /* the local session is dropped regardless */ }
  }
  applySession(null);
  if (opts?.clearLocal) await wipeLocalFor(null);
}

/**
 * Resolves an account mismatch (state.accountMismatch):
 * - 'use-this-account': ERASES this device's data (the other account's — it stays in that account's
 *   cloud copy if it was synced), then downloads the signed-in account's data.
 * - 'sign-out': signs out and keeps the device's data untouched.
 */
export async function resolveAccountMismatch(choice: 'use-this-account' | 'sign-out'): Promise<void> {
  if (choice === 'sign-out') return signOut();
  const u = user;
  if (!u) return;
  await runner.idle();
  await wipeLocalFor(u);
  setState({ accountMismatch: null, error: null });
  return syncNow();
}

/**
 * Call after Import backup (it replaces the local tables without per-record change events).
 * Makes the next sync push EVERY local record and re-pull the whole account. The server keeps,
 * per record, whichever copy has the newer updatedAt, so an import MERGES with the cloud: records
 * that were edited more recently elsewhere keep the cloud version (and that version comes back down).
 */
export async function resetSyncCursors(): Promise<void> {
  await runner.idle(); // a sync finishing later would otherwise overwrite the reset cursors
  const owner = getLocalOwner();
  if (owner) resetCursors(owner.id);
  if (syncConfigured && user) trigger();
}
