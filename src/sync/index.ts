// Sync module CONTRACT (Milestone 2). STUB bodies — owned by the sync team.
// Local IndexedDB (src/db.ts) stays the source the UI reads from; this module mirrors it to Supabase.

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
}

/** True when src/config.ts has a Supabase URL and key. */
export const syncConfigured = false;

/** Call once at startup (main.tsx). Restores the session, then syncs on: sign-in, app start,
 *  coming back online, tab becoming visible, local data changes (debounced ~2s) and every 5 min. */
export function startSync(): void {}

/** React hook: live SyncState. */
export function useSync(): SyncState {
  return { status: 'unconfigured', email: null, lastSyncedAt: null, error: null };
}

export async function syncNow(): Promise<void> {}

/** Sends a 6-digit sign-in code to the email address. */
export async function sendEmailCode(_email: string): Promise<void> {
  throw new Error('not implemented');
}
/** Verifies the code and signs in; triggers a full sync. */
export async function verifyEmailCode(_email: string, _code: string): Promise<void> {
  throw new Error('not implemented');
}
/** Redirect-based Google sign-in (returns to the app). */
export async function signInWithGoogle(): Promise<void> {
  throw new Error('not implemented');
}
/** Signs out. Local data stays on the device unless `clearLocal` is true. */
export async function signOut(_opts?: { clearLocal?: boolean }): Promise<void> {}
