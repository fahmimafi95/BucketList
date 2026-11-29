// The sync engine: push local changes, then pull remote changes, merging by last-write-wins on the
// record's own `updatedAt`. Pure logic over Dexie + an injectable Transport (no Supabase import here).
import Dexie, { type Table, type Transaction } from 'dexie';
import { db, observeTimestamp } from '../db';
import { KINDS, type Kind, type PullKey, type RemoteRow, type Transport } from './types';
import { clearUserState, getLocalOwner, loadUserState, saveUserState, setLocalOwner, type LocalOwner } from './storage';

export const PUSH_BATCH = 500;
export const PULL_PAGE = 1000;
/**
 * The push cursor is set to (sync start − this margin), never to a record's own timestamp.
 * Records pulled from other devices carry THEIR clock's timestamps; using them as the push cursor
 * could jump the cursor past this device's clock and silently skip later local edits. The margin
 * also covers a write whose `now()` ran just before the push query but committed just after it.
 * Cost: a record changed in the last second before a sync is pushed again next time (the server ignores
 * equal copies). Local edits are synced ~2 s after they happen, so normally nothing is pushed twice.
 */
export const PUSH_MARGIN_MS = 1_000;
/**
 * Pulls re-read this much before the stored cursor. server_updated_at is stamped when a row is
 * written but becomes visible at COMMIT, so a slower concurrent push (another device) could commit
 * a row stamped slightly before rows we already saw. Re-reading a window is harmless: merging is idempotent.
 */
export const PULL_OVERLAP_MS = 60_000;

const isoMs = (ms: number) => new Date(ms).toISOString();
/** Parses ISO / Postgres timestamptz text (microseconds, "+00:00") to epoch ms. */
export function tsToMs(ts: string): number {
  const norm = ts
    .trim()
    .replace(' ', 'T')
    .replace(/(\.\d{3})\d+/, '$1')
    .replace(/([+-]\d{2})$/, '$1:00');
  const ms = Date.parse(norm);
  return Number.isNaN(ms) ? 0 : ms;
}

type AnyRecord = { id: string; updatedAt: string; deleted?: boolean; [k: string]: unknown };
const table = (kind: Kind) => db.table(kind) as Table<AnyRecord, string>;
const allTables = () => [db.goals, db.subgoals, db.entries, db.settings];

function toRow(kind: Kind, rec: AnyRecord): RemoteRow {
  return { kind, id: rec.id, data: rec, updated_at: rec.updatedAt, deleted: !!rec.deleted };
}
const valid = (r: AnyRecord | undefined): r is AnyRecord =>
  !!r && typeof r.id === 'string' && typeof r.updatedAt === 'string';

/** All local records (tombstones included) with updatedAt > since; everything when since is null. Sorted by updatedAt. */
export async function collectLocalChanges(since: string | null): Promise<RemoteRow[]> {
  const rows: RemoteRow[] = [];
  await db.transaction('r', allTables(), async () => {
    for (const kind of KINDS) {
      const t = table(kind);
      let recs: AnyRecord[];
      if (since == null) recs = await t.toArray();
      else if (kind === 'settings') recs = (await t.toArray()).filter((r) => r.updatedAt > since); // not indexed
      else recs = await t.where('updatedAt').above(since).toArray();
      for (const r of recs) if (valid(r)) rows.push(toRow(kind, r));
    }
  });
  return rows.sort((a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0));
}

/** Writes remote rows into IndexedDB where they are newer than the local copy (or it is missing). Returns rows written. */
export async function mergeRemote(rows: RemoteRow[]): Promise<number> {
  const byKind = new Map<Kind, Map<string, RemoteRow>>();
  for (const r of rows) {
    if (!KINDS.includes(r.kind) || typeof r.id !== 'string' || typeof r.updated_at !== 'string') continue;
    const m = byKind.get(r.kind) ?? new Map<string, RemoteRow>();
    const prev = m.get(r.id);
    if (!prev || r.updated_at > prev.updated_at) m.set(r.id, r);
    byKind.set(r.kind, m);
  }
  if (!byKind.size) return 0;
  let written = 0;
  await db.transaction('rw', allTables(), async () => {
    if (Dexie.currentTransaction) remoteTx.add(Dexie.currentTransaction);
    for (const [kind, m] of byKind) {
      const t = table(kind);
      const incoming = [...m.values()];
      const locals = await t.bulkGet(incoming.map((r) => r.id));
      const puts: AnyRecord[] = [];
      incoming.forEach((r, i) => {
        const local = locals[i];
        if (local && !(r.updated_at > local.updatedAt)) return; // local copy is the same or newer: keep it
        const rec: AnyRecord = { ...(r.data ?? {}), id: r.id, updatedAt: r.updated_at };
        if (r.deleted) rec.deleted = true;
        puts.push(rec);
      });
      if (puts.length) await t.bulkPut(puts);
      written += puts.length;
      for (const r of incoming) observeTimestamp(r.updated_at);
    }
  });
  return written;
}

export interface SyncStats {
  pushed: number;
  applied: number;
  conflicts: number;
  pulled: number;
  merged: number;
}

export interface SyncOptions {
  /** Clock for cursor maths (epoch ms). Injected by tests. */
  now?: () => number;
  pushBatch?: number;
  pullPage?: number;
}

export async function pushChanges(transport: Transport, userId: string, opts: SyncOptions = {}) {
  const clock = opts.now ?? Date.now;
  const batchSize = opts.pushBatch ?? PUSH_BATCH;
  const safe = isoMs(clock() - PUSH_MARGIN_MS);
  const stored = loadUserState(userId).pushCursor;
  // min(stored, safe): if this device's clock went backwards, don't trust a cursor "from the future".
  const from = stored == null ? null : stored < safe ? stored : safe;
  const rows = await collectLocalChanges(from);
  let applied = 0;
  let conflicts = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const res = await transport.pushRecords(batch);
    applied += res.applied;
    conflicts += res.conflicts.length;
    // The server holds a NEWER copy than ours (edited on another device): take it, so devices converge.
    if (res.conflicts.length) await mergeRemote(res.conflicts);
    // Progress cursor (rows are sorted): everything strictly older than this batch's last row is on the server.
    if (i + batchSize < rows.length) {
      const prog = isoMs(tsToMs(batch[batch.length - 1].updated_at) - 1);
      if (prog < safe && (from == null || prog > from)) saveUserState(userId, { pushCursor: prog });
    }
  }
  saveUserState(userId, { pushCursor: safe });
  return { pushed: rows.length, applied, conflicts };
}

export async function pullChanges(transport: Transport, userId: string, opts: SyncOptions = {}) {
  const pageSize = opts.pullPage ?? PULL_PAGE;
  const cursor = loadUserState(userId).pullCursor;
  let after: PullKey | null = cursor == null ? null : { ts: isoMs(Math.max(0, tsToMs(cursor) - PULL_OVERLAP_MS)) };
  let max = cursor;
  let pulled = 0;
  let merged = 0;
  for (;;) {
    const page = await transport.pullAfter(after, pageSize);
    pulled += page.length;
    merged += await mergeRemote(page);
    const last = page[page.length - 1];
    if (!last?.server_updated_at) break;
    if (max == null || tsToMs(last.server_updated_at) >= tsToMs(max)) {
      max = last.server_updated_at;
      saveUserState(userId, { pullCursor: max });
    }
    if (page.length < pageSize) break;
    // Keyset paging on (server_updated_at, kind, id): rows sharing a timestamp across the page edge are not lost.
    after = { ts: last.server_updated_at, kind: last.kind, id: last.id };
  }
  return { pulled, merged };
}

/** One full cycle: push first, then pull. Throws on transport errors (cursors keep their last safe value). */
export async function syncOnce(transport: Transport, userId: string, opts: SyncOptions = {}): Promise<SyncStats> {
  const push = await pushChanges(transport, userId, opts);
  const pull = await pullChanges(transport, userId, opts);
  saveUserState(userId, { lastSyncedAt: isoMs((opts.now ?? Date.now)()) });
  return { ...push, ...pull };
}

/** Forget what has been pushed/pulled for this user: the next sync pushes every local record and pulls everything. */
export function resetCursors(userId: string) {
  saveUserState(userId, { pushCursor: null, pullCursor: null });
}

export async function hasLocalData(): Promise<boolean> {
  const counts = await Promise.all(allTables().map((t) => t.count()));
  return counts.some((c) => c > 0);
}

export async function clearLocalData() {
  await db.transaction('rw', allTables(), async () => {
    await Promise.all(allTables().map((t) => t.clear()));
  });
}

/**
 * Decides whether `user` may sync the data currently on this device.
 * - 'ok'       — the data already belongs to this user.
 * - 'adopted'  — device data had no owner (Milestone-1 data, or the device is empty): it now belongs to
 *                this user and cursors are reset, so everything is pushed and the whole account is pulled.
 * - 'mismatch' — the device holds ANOTHER account's data. Nothing is uploaded; the UI must ask.
 */
export async function claimLocalData(user: LocalOwner): Promise<'ok' | 'adopted' | 'mismatch'> {
  const owner = getLocalOwner();
  if (owner?.id === user.id) {
    if (owner.email !== user.email) setLocalOwner(user);
    return 'ok';
  }
  if (owner && (await hasLocalData())) return 'mismatch';
  setLocalOwner(user);
  resetCursors(user.id);
  return 'adopted';
}

/** Wipes this device's data and hands the (now empty) device to `user`, or to nobody. */
export async function wipeLocalFor(user: LocalOwner | null) {
  const prev = getLocalOwner();
  await clearLocalData();
  if (prev) clearUserState(prev.id);
  setLocalOwner(user);
  if (user) resetCursors(user.id);
}

// ---------- Local change detection ----------

/** Transactions opened by mergeRemote: their writes came FROM the server and must not trigger a push. */
const remoteTx = new WeakSet<Transaction>();

/**
 * Calls `cb` (synchronously, inside the writing transaction — keep it cheap) whenever the app writes a
 * record locally (create / update / delete). Writes made by the sync engine itself are ignored.
 * Note: Table.clear() (used by importBackup) fires no hooks — call resetSyncCursors() after an import.
 */
export function watchLocalChanges(cb: () => void): () => void {
  const onWrite = (trans: Transaction) => {
    if (!remoteTx.has(trans)) cb();
  };
  const creating = (_k: unknown, _o: unknown, trans: Transaction) => { onWrite(trans); };
  const updating = (_m: unknown, _k: unknown, _o: unknown, trans: Transaction) => { onWrite(trans); };
  const deleting = (_k: unknown, _o: unknown, trans: Transaction) => { onWrite(trans); };
  for (const t of allTables()) {
    t.hook('creating', creating);
    t.hook('updating', updating);
    t.hook('deleting', deleting);
  }
  return () => {
    for (const t of allTables()) {
      t.hook('creating').unsubscribe(creating);
      t.hook('updating').unsubscribe(updating);
      t.hook('deleting').unsubscribe(deleting);
    }
  };
}
