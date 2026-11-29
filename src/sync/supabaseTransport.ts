// Supabase-backed Transport + client factory. This file (and @supabase/supabase-js) is loaded with a
// dynamic import only when src/config.ts is filled in, so the local-only app never ships or runs it.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { NetworkError, type PushResult, type RemoteRow, type Transport } from './types';

export function createSupabase(url: string, key: string): SupabaseClient {
  return createClient(url, key, {
    auth: {
      flowType: 'pkce',
      persistSession: true,       // session in localStorage, restored on next start
      autoRefreshToken: true,
      detectSessionInUrl: true,   // finishes an OAuth (PKCE ?code=) redirect on startup and cleans the URL
      storageKey: 'bucketlist.auth',
    },
  });
}

interface PgError {
  message: string;
  code?: string;
}

/** postgrest-js reports fetch() failures as { status: 0 } instead of throwing. */
function check(error: PgError | null, status: number) {
  if (!error) return;
  if (status === 0 || /^(TypeError|FetchError)\b/.test(error.message)) throw new NetworkError(error.message);
  const e = new Error(error.message || 'Sync failed');
  (e as Error & { code?: string; status?: number }).code = error.code;
  (e as Error & { code?: string; status?: number }).status = status;
  throw e;
}

/** PostgREST logic-tree value quoting (timestamps contain ':' and '+'; ids are app-generated uuids). */
const quote = (v: string) => `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export function supabaseTransport(client: SupabaseClient): Transport {
  return {
    async pushRecords(rows: RemoteRow[]): Promise<PushResult> {
      const payload = rows.map(({ kind, id, data, updated_at, deleted }) => ({ kind, id, data, updated_at, deleted }));
      const { data, error, status } = await client.rpc('push_records', { rows: payload });
      check(error, status);
      const res = (data ?? {}) as { applied?: number; conflicts?: RemoteRow[] };
      return { applied: res.applied ?? 0, conflicts: res.conflicts ?? [] };
    },
    async pullAfter(after, limit) {
      let q = client.from('records').select('kind,id,data,updated_at,deleted,server_updated_at');
      if (after?.kind && after.id) {
        const ts = quote(after.ts);
        q = q
          .gte('server_updated_at', after.ts)
          .or(
            `server_updated_at.gt.${ts},` +
              `and(server_updated_at.eq.${ts},kind.gt.${quote(after.kind)}),` +
              `and(server_updated_at.eq.${ts},kind.eq.${quote(after.kind)},id.gt.${quote(after.id)})`,
          );
      } else if (after) {
        q = q.gt('server_updated_at', after.ts);
      }
      const { data, error, status } = await q
        .order('server_updated_at', { ascending: true })
        .order('kind', { ascending: true })
        .order('id', { ascending: true })
        .limit(limit);
      check(error, status);
      return (data ?? []) as RemoteRow[];
    },
  };
}
