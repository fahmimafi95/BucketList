import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db';
import * as A from '../actions';
import {
  claimLocalData, collectLocalChanges, mergeRemote, pullChanges, pushChanges, resetCursors, syncOnce,
  tsToMs, watchLocalChanges, wipeLocalFor, PULL_OVERLAP_MS,
} from './engine';
import { createSerialRunner } from './runner';
import { _resetStorageForTests, getLocalOwner, loadUserState, setLocalOwner } from './storage';
import { NetworkError, isNetworkError, type Kind, type PushResult, type RemoteRow, type Transport } from './types';

// ---------- controllable clock (db.now() and the engine both read Date.now) ----------
let clock = Date.UTC(2026, 0, 1);
const advance = (ms: number) => { clock += ms; };
const iso = (ms: number) => new Date(ms).toISOString();

// ---------- in-memory fake of the Supabase `records` table + push_records RPC ----------
class FakeServer {
  rows = new Map<string, RemoteRow>();
  online = true;
  pushCalls: RemoteRow[][] = [];
  pullCalls = 0;
  private serverClock = Date.UTC(2026, 0, 1);
  /** server_updated_at as Postgres prints it (microseconds, +00:00). */
  private stamp(sameAsLast = false) {
    if (!sameAsLast) this.serverClock += 1;
    return new Date(this.serverClock).toISOString().replace('Z', '123+00:00');
  }
  private key = (kind: string, id: string) => `${kind}/${id}`;

  /** A write made by "another device" directly on the server. */
  put(kind: Kind, data: Record<string, unknown> & { id: string; updatedAt: string; deleted?: boolean }, sameStamp = false) {
    const prev = this.rows.get(this.key(kind, data.id));
    if (prev && !(data.updatedAt > prev.updated_at)) return false;
    this.rows.set(this.key(kind, data.id), {
      kind, id: data.id, data, updated_at: data.updatedAt, deleted: !!data.deleted, server_updated_at: this.stamp(sameStamp),
    });
    return true;
  }
  get(kind: Kind, id: string) { return this.rows.get(this.key(kind, id)); }

  transport(): Transport {
    return {
      pushRecords: async (rows): Promise<PushResult> => {
        if (!this.online) throw new TypeError('Failed to fetch');
        this.pushCalls.push(rows);
        let applied = 0;
        const conflicts: RemoteRow[] = [];
        for (const r of rows) {
          const cur = this.get(r.kind, r.id);
          if (!cur || r.updated_at > cur.updated_at) {
            this.rows.set(this.key(r.kind, r.id), { ...r, server_updated_at: this.stamp() });
            applied++;
          } else if (cur.updated_at > r.updated_at) conflicts.push(cur);
        }
        return { applied, conflicts };
      },
      pullAfter: async (after, limit) => {
        if (!this.online) throw new NetworkError();
        this.pullCalls++;
        const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
        const order = (a: RemoteRow, b: RemoteRow) =>
          tsToMs(a.server_updated_at!) - tsToMs(b.server_updated_at!) || cmp(a.kind, b.kind) || cmp(a.id, b.id);
        return [...this.rows.values()]
          .filter((r) => {
            if (!after) return true;
            const d = tsToMs(r.server_updated_at!) - tsToMs(after.ts);
            if (d !== 0 || !after.kind || !after.id) return d > 0;
            return cmp(r.kind, after.kind) > 0 || (r.kind === after.kind && cmp(r.id, after.id) > 0);
          })
          .sort(order)
          .slice(0, limit);
      },
    };
  }
}

const U = 'user-1';
const goalInput = (name: string): A.GoalInput => ({ name, emoji: '*', color: '#000', leaveDays: 0, buffer: 0, notes: '' });
const remoteGoal = (id: string, name: string, updatedAt: string, extra: Record<string, unknown> = {}) => ({
  id, name, emoji: '*', color: '#000', priority: 9, leaveDays: 0, buffer: 0, notes: '', status: 'active',
  createdAt: updatedAt, updatedAt, ...extra,
});

let server: FakeServer;
let T: Transport;

beforeEach(async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => clock);
  advance(60_000);
  await Promise.all([db.goals.clear(), db.subgoals.clear(), db.entries.clear(), db.settings.clear()]);
  _resetStorageForTests();
  server = new FakeServer();
  T = server.transport();
});
afterEach(() => vi.restoreAllMocks());

describe('first sync', () => {
  it('merges Milestone-1 local data with what is already in the cloud', async () => {
    const localId = await A.addGoal(goalInput('Local house'));
    await A.addEntry('deposit', 5000, '2026-01-02');
    server.put('goals', remoteGoal('g-remote', 'Remote trip', iso(clock - 30_000)));

    expect(await claimLocalData({ id: U, email: 'a@x' })).toBe('adopted');
    const stats = await syncOnce(T, U);

    expect(stats.pushed).toBe(2);
    expect(server.get('goals', localId)?.data.name).toBe('Local house');
    expect([...server.rows.values()].filter((r) => r.kind === 'entries')).toHaveLength(1);
    expect((await db.goals.get('g-remote'))?.name).toBe('Remote trip');
    expect(await db.goals.count()).toBe(2);
    const st = loadUserState(U);
    expect(st.pushCursor).not.toBeNull();
    expect(st.pullCursor).not.toBeNull();
    expect(st.lastSyncedAt).not.toBeNull();
  });

  it('pushes settings with id "settings"', async () => {
    await A.saveSettings({ language: 'ms' });
    await syncOnce(T, U);
    expect(server.get('settings', 'settings')?.data.language).toBe('ms');
  });
});

describe('last-write-wins', () => {
  it('a newer remote edit overwrites the local copy; an older one does not', async () => {
    const id = await A.addGoal(goalInput('Old name'));
    await syncOnce(T, U);
    advance(10_000);
    const local = (await db.goals.get(id))!;

    server.put('goals', { ...local, name: 'Edited elsewhere', updatedAt: iso(clock) });
    await syncOnce(T, U);
    expect((await db.goals.get(id))?.name).toBe('Edited elsewhere');

    // Stale row arriving later (e.g. re-pulled in the overlap window) must not win.
    await mergeRemote([{ kind: 'goals', id, data: { ...local, name: 'Stale' }, updated_at: local.updatedAt, deleted: false }]);
    expect((await db.goals.get(id))?.name).toBe('Edited elsewhere');
  });

  it('a newer local edit overwrites the server copy', async () => {
    const id = await A.addGoal(goalInput('v1'));
    await syncOnce(T, U);
    advance(10_000);
    await A.updateGoal(id, { name: 'v2' });
    const stats = await syncOnce(T, U);
    expect(stats.applied).toBe(1);
    expect(server.get('goals', id)?.data.name).toBe('v2');
  });

  it('when the server holds a newer copy than a pending local change, the device adopts the server copy', async () => {
    const id = await A.addGoal(goalInput('v1'));
    await syncOnce(T, U);
    advance(10_000);
    await A.updateGoal(id, { name: 'local (older)' });
    const local = (await db.goals.get(id))!;
    advance(1_000);
    server.put('goals', { ...local, name: 'remote (newer)', updatedAt: iso(clock) });

    const stats = await pushChanges(T, U); // push only: the conflict reply alone must fix the device
    expect(stats.conflicts).toBe(1);
    expect(server.get('goals', id)?.data.name).toBe('remote (newer)');
    expect((await db.goals.get(id))?.name).toBe('remote (newer)');
  });
});

describe('tombstones', () => {
  it('local deletes reach the server as deleted rows (never hard-deleted)', async () => {
    const id = await A.addGoal(goalInput('Doomed'));
    await A.addSubgoal(id, { name: 'part', budget: 100, notes: '' });
    await syncOnce(T, U);
    advance(10_000);
    await A.deleteGoal(id);
    await syncOnce(T, U);
    expect(server.get('goals', id)?.deleted).toBe(true);
    expect(server.get('goals', id)?.data.deleted).toBe(true);
    expect([...server.rows.values()].filter((r) => r.kind === 'subgoals').every((r) => r.deleted)).toBe(true);
  });

  it('remote deletes are applied locally as tombstones', async () => {
    const id = await A.addGoal(goalInput('Keep?'));
    await syncOnce(T, U);
    advance(10_000);
    const local = (await db.goals.get(id))!;
    server.put('goals', { ...local, deleted: true, updatedAt: iso(clock) });
    await syncOnce(T, U);
    expect((await db.goals.get(id))?.deleted).toBe(true);
  });
});

describe('cursors and paging', () => {
  it('pulls every page (including timestamp ties across a page edge) and stores the max server time', async () => {
    for (let i = 0; i < 7; i++) server.put('entries', { id: `e${i}`, type: 'deposit', amount: i, date: '2026-01-01', note: '', createdAt: iso(clock), updatedAt: iso(clock + i) }, i === 3 || i === 4);
    const res = await pullChanges(T, U, { pullPage: 3 });
    expect(res.pulled).toBe(7);
    expect(await db.entries.count()).toBe(7);
    const maxTs = [...server.rows.values()].map((r) => r.server_updated_at!).sort().at(-1);
    expect(loadUserState(U).pullCursor).toBe(maxTs);
  });

  it('a later pull only asks for the recent window and merges nothing twice', async () => {
    server.put('goals', remoteGoal('g1', 'one', iso(clock)));
    await pullChanges(T, U);
    const cursor = loadUserState(U).pullCursor!;
    const calls: (string | undefined)[] = [];
    const spy: Transport = { ...T, pullAfter: (a, l) => { calls.push(a?.ts); return T.pullAfter(a, l); } };
    const res = await pullChanges(spy, U);
    expect(calls[0]).toBe(iso(tsToMs(cursor) - PULL_OVERLAP_MS));
    expect(res.merged).toBe(0);
  });

  it('pushes in batches', async () => {
    for (let i = 0; i < 5; i++) await A.addEntry('deposit', 100 + i, '2026-01-03');
    const res = await pushChanges(T, U, { pushBatch: 2 });
    expect(res.pushed).toBe(5);
    expect(server.pushCalls.map((b) => b.length)).toEqual([2, 2, 1]);
  });

  it('does not advance cursors when the network fails mid-sync', async () => {
    await A.addGoal(goalInput('x'));
    server.online = false;
    await expect(syncOnce(T, U)).rejects.toThrow();
    expect(loadUserState(U).pushCursor).toBeNull();
    server.online = true;
    const stats = await syncOnce(T, U);
    expect(stats.pushed).toBe(1);
  });
});

describe('no needless re-push', () => {
  it('a second sync pushes nothing, including records that were just pulled', async () => {
    await A.addGoal(goalInput('mine'));
    server.put('goals', remoteGoal('g-remote', 'theirs', iso(clock - 1000)));
    advance(2_000); // the app syncs ~2 s after a local change
    await syncOnce(T, U);
    advance(10_000);
    const again = await syncOnce(T, U);
    expect(again.pushed).toBe(0);
    expect(again.merged).toBe(0);
    advance(10_000);
    expect((await syncOnce(T, U)).pushed).toBe(0);
  });

  it('a record pulled with a timestamp from a fast clock does not hide later local edits', async () => {
    const id = await A.addGoal(goalInput('a'));
    await syncOnce(T, U);
    advance(10_000);
    // Another device whose clock is 1 hour ahead edits a different goal.
    server.put('goals', remoteGoal('g-future', 'future', iso(clock + 3_600_000)));
    await syncOnce(T, U);
    advance(10_000);
    await A.updateGoal(id, { name: 'edited after' });
    await syncOnce(T, U);
    expect(server.get('goals', id)?.data.name).toBe('edited after');
  });

  it('local-change watcher ignores writes made by the sync engine', async () => {
    const seen = vi.fn();
    const stop = watchLocalChanges(seen);
    try {
      await mergeRemote([{ kind: 'goals', id: 'g9', data: remoteGoal('g9', 'r', iso(clock)), updated_at: iso(clock), deleted: false }]);
      await db.transaction('r', db.goals, () => db.goals.count()); // let hooks settle
      expect(seen).not.toHaveBeenCalled();
      await A.addGoal(goalInput('local'));
      expect(seen).toHaveBeenCalled();
    } finally {
      stop();
    }
  });
});

describe('import backup', () => {
  it('a restored backup wins over newer cloud edits (fresh updatedAt on import)', async () => {
    const id = await A.addGoal(goalInput('before import'));
    await syncOnce(T, U);
    const backup = await A.exportBackup();
    advance(10_000);
    await A.updateGoal(id, { name: 'edited after backup' });
    await syncOnce(T, U);
    advance(10_000);

    // An old backup restored on another day, containing an extra record never synced.
    backup.goals.push(remoteGoal('g-only-in-backup', 'from backup', iso(clock - 86_400_000)) as never);
    await A.importBackup(backup);
    // importBackup stamps every restored record with a fresh updatedAt, so it is pushed even without a reset.
    expect((await collectLocalChanges(loadUserState(U).pushCursor)).length).toBeGreaterThanOrEqual(2);

    resetCursors(U);
    const stats = await syncOnce(T, U);
    expect(stats.pushed).toBeGreaterThanOrEqual(2);
    expect(server.get('goals', 'g-only-in-backup')?.data.name).toBe('from backup');
    // Restore wins: the backup's version replaces the newer cloud edit, here and on the server.
    expect(server.get('goals', id)?.data.name).toBe('before import');
    expect((await db.goals.get(id))?.name).toBe('before import');
  });
});

describe('accounts on one device', () => {
  it('adopts unowned data, then refuses to mix another account in', async () => {
    await A.addGoal(goalInput('owner data'));
    expect(await claimLocalData({ id: U, email: 'a@x' })).toBe('adopted');
    expect(await claimLocalData({ id: U, email: 'a@x' })).toBe('ok');
    expect(await claimLocalData({ id: 'user-2', email: 'b@x' })).toBe('mismatch');
    expect(getLocalOwner()?.id).toBe(U);
  });

  it('wiping hands an empty device to the new account, which then pulls only its own data', async () => {
    await A.addGoal(goalInput('owner data'));
    await claimLocalData({ id: U, email: 'a@x' });
    await wipeLocalFor({ id: 'user-2', email: 'b@x' });
    expect(await db.goals.count()).toBe(0);
    expect(await claimLocalData({ id: 'user-2', email: 'b@x' })).toBe('ok');
  });

  it('an owner key left over on an empty device does not block a new account', async () => {
    setLocalOwner({ id: U, email: 'a@x' });
    expect(await claimLocalData({ id: 'user-2', email: 'b@x' })).toBe('adopted');
  });
});

describe('error classification', () => {
  it('network failures are offline, server errors are not', () => {
    expect(isNetworkError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isNetworkError(new TypeError('Load failed'))).toBe(true);
    expect(isNetworkError(new NetworkError())).toBe(true);
    expect(isNetworkError(Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' }))).toBe(true);
    expect(isNetworkError(new Error('permission denied for table records'))).toBe(false);
    expect(isNetworkError(new TypeError('Cannot read properties of undefined'))).toBe(false);
  });

  it('parses Postgres timestamps', () => {
    expect(tsToMs('2026-01-01T00:00:00.123456+00:00')).toBe(Date.UTC(2026, 0, 1, 0, 0, 0, 123));
    expect(tsToMs('2026-01-01 00:00:00+00')).toBe(Date.UTC(2026, 0, 1));
  });
});

describe('serial runner', () => {
  it('never runs two jobs at once and coalesces callers into one follow-up', async () => {
    let active = 0;
    let maxActive = 0;
    let runs = 0;
    let release: () => void = () => {};
    const runner = createSerialRunner(async () => {
      runs++;
      active++;
      maxActive = Math.max(maxActive, active);
      await new Promise<void>((r) => { release = r; });
      active--;
    });
    const first = runner.run();
    const followers = [runner.run(), runner.run(), runner.run()];
    expect(followers[0]).toBe(followers[2]);
    release();
    await first;
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all(followers);
    expect(runs).toBe(2);
    expect(maxActive).toBe(1);
    await runner.idle();
    expect(runner.busy).toBe(false);
  });

  it('propagates failures to callers and keeps working afterwards', async () => {
    let fail = true;
    const runner = createSerialRunner(async () => {
      if (fail) throw new Error('boom');
    });
    await expect(runner.run()).rejects.toThrow('boom');
    fail = false;
    await expect(runner.run()).resolves.toBeUndefined();
  });
});
