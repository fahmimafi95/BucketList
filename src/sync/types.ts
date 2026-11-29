// Shared sync types. The Transport interface is what the engine talks to; the real implementation
// is Supabase (supabaseTransport.ts), tests use an in-memory fake.

export const KINDS = ['goals', 'subgoals', 'entries', 'settings'] as const;
export type Kind = (typeof KINDS)[number];

/** One row of the generic `records` table (see supabase/schema.sql). */
export interface RemoteRow {
  kind: Kind;
  id: string;
  /** The full local record (Goal / Subgoal / PoolEntry / Settings) as stored in IndexedDB. */
  data: Record<string, unknown>;
  /** Copy of data.updatedAt — the last-write-wins key (ISO string, compared lexicographically). */
  updated_at: string;
  deleted: boolean;
  /** Set by the server (timestamptz as text). Present on pulled rows only. */
  server_updated_at?: string;
}

export interface PushResult {
  /** Rows the server accepted (incoming updated_at was newer than the stored copy, or new). */
  applied: number;
  /** Server copies that are strictly NEWER than what we sent — merged locally so devices converge. */
  conflicts: RemoteRow[];
}

/** Position in the pull order (server_updated_at, kind, id). Without kind/id: "after this time". */
export interface PullKey {
  ts: string;
  kind?: Kind;
  id?: string;
}

export interface Transport {
  pushRecords(rows: RemoteRow[]): Promise<PushResult>;
  /**
   * The signed-in user's rows strictly after `after` in (server_updated_at, kind, id) order
   * (after = null: from the beginning), ordered that way, at most `limit` rows.
   */
  pullAfter(after: PullKey | null, limit: number): Promise<RemoteRow[]>;
}

/** Thrown by transports when the network (not the server) failed: the UI shows 'offline', not 'error'. */
export class NetworkError extends Error {
  constructor(message = 'Network unavailable') {
    super(message);
    this.name = 'NetworkError';
  }
}

export function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (e instanceof NetworkError) return true;
  if (e instanceof TypeError) {
    // fetch() rejects with TypeError: "Failed to fetch" (Chrome), "NetworkError when attempting…" (Firefox),
    // "Load failed" / "The network connection was lost" (Safari).
    return /fetch|network|load failed|connection/i.test(e.message);
  }
  const name = (e as { name?: string } | null)?.name;
  return name === 'AuthRetryableFetchError';
}
