// Small per-device sync bookkeeping in localStorage (in-memory fallback for tests / private mode).
// Everything is keyed by Supabase user id so two accounts on one device never share cursors.

export interface UserSyncState {
  /** Local updatedAt (ISO) below which every local record is known to be on the server. */
  pushCursor: string | null;
  /** Highest server_updated_at seen by a pull (server timestamptz text). */
  pullCursor: string | null;
  lastSyncedAt: string | null;
}

/** Which account the data in this device's IndexedDB belongs to. Absent = never synced (Milestone-1 data). */
export interface LocalOwner {
  id: string;
  email: string | null;
}

const PREFIX = 'bucketlist.sync.v1.';
const memory = new Map<string, string>();

function ls(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
function read<T>(key: string): T | null {
  let raw: string | null | undefined;
  try {
    raw = ls()?.getItem(PREFIX + key);
  } catch { /* ignore */ }
  if (raw == null) raw = memory.get(PREFIX + key);
  if (raw == null) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}
function write(key: string, value: unknown) {
  const raw = JSON.stringify(value);
  memory.set(PREFIX + key, raw);
  try {
    ls()?.setItem(PREFIX + key, raw);
  } catch { /* quota / private mode: memory copy still works for this session */ }
}
function remove(key: string) {
  memory.delete(PREFIX + key);
  try {
    ls()?.removeItem(PREFIX + key);
  } catch { /* ignore */ }
}

const EMPTY: UserSyncState = { pushCursor: null, pullCursor: null, lastSyncedAt: null };

export function loadUserState(userId: string): UserSyncState {
  return { ...EMPTY, ...(read<UserSyncState>('user.' + userId) ?? {}) };
}
export function saveUserState(userId: string, patch: Partial<UserSyncState>) {
  write('user.' + userId, { ...loadUserState(userId), ...patch });
}
export function clearUserState(userId: string) {
  remove('user.' + userId);
}

export function getLocalOwner(): LocalOwner | null {
  return read<LocalOwner>('owner');
}
export function setLocalOwner(owner: LocalOwner | null) {
  if (owner) write('owner', owner);
  else remove('owner');
}

/** Test helper: forget everything. */
export function _resetStorageForTests() {
  for (const k of [...memory.keys()]) {
    memory.delete(k);
    try {
      ls()?.removeItem(k);
    } catch { /* ignore */ }
  }
}
