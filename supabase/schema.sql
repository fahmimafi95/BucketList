-- BucketList cloud sync schema. Paste the whole file into Supabase → SQL Editor → Run.
-- Safe to run again (idempotent): it never deletes your data.

-- One generic table holding every synced record (goals, subgoals, pool entries, settings).
create table if not exists public.records (
  user_id           uuid        not null default auth.uid() references auth.users on delete cascade,
  kind              text        not null check (kind in ('goals', 'subgoals', 'entries', 'settings')),
  id                text        not null,
  data              jsonb       not null,
  updated_at        text        not null,           -- the record's own updatedAt (ISO, last-write-wins key)
  deleted           boolean     not null default false,
  server_updated_at timestamptz not null default now(),  -- set by trigger; the pull cursor
  primary key (user_id, kind, id)
);

create index if not exists records_user_server_updated_idx
  on public.records (user_id, server_updated_at);

-- Row-Level Security: each signed-in user sees and writes only their own rows. No DELETE (soft deletes only).
alter table public.records enable row level security;

drop policy if exists "records_select_own" on public.records;
create policy "records_select_own" on public.records
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "records_insert_own" on public.records;
create policy "records_insert_own" on public.records
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "records_update_own" on public.records;
create policy "records_update_own" on public.records
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.records from anon;
revoke delete, truncate on public.records from authenticated;
grant select, insert, update on public.records to authenticated;

-- Server timestamp for every insert/update (clock_timestamp = real time, not transaction start).
create or replace function public.records_set_server_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists records_set_server_updated_at on public.records;
create trigger records_set_server_updated_at
  before insert or update on public.records
  for each row execute function public.records_set_server_updated_at();

-- Upload a batch of records for the signed-in user.
-- rows: [{ "kind": "goals", "id": "...", "data": {...}, "updated_at": "2026-...Z", "deleted": false }, ...]
-- Each row is written ONLY IF its updated_at is newer than the stored copy (last-write-wins;
-- ISO strings compare correctly as text, compared with the "C" collation).
-- Returns { "applied": <rows written>, "conflicts": [stored rows that are NEWER than what was sent] }
-- so the app can adopt the newer copy immediately.
create or replace function public.push_records(rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  n_applied integer;
  newer jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '28000';
  end if;
  if rows is null or jsonb_typeof(rows) <> 'array' then
    raise exception 'rows must be a JSON array' using errcode = '22023';
  end if;

  with incoming as (
    select distinct on (r.kind, r.id)
           r.kind, r.id, r.data, r.updated_at, coalesce(r.deleted, false) as deleted
    from jsonb_to_recordset(rows) as r(kind text, id text, data jsonb, updated_at text, deleted boolean)
    where r.kind is not null and r.id is not null and r.data is not null and r.updated_at is not null
    order by r.kind, r.id, r.updated_at collate "C" desc
  ), written as (
    insert into public.records as t (user_id, kind, id, data, updated_at, deleted)
    select uid, i.kind, i.id, i.data, i.updated_at, i.deleted from incoming i
    on conflict (user_id, kind, id) do update
      set data = excluded.data,
          updated_at = excluded.updated_at,
          deleted = excluded.deleted
      where t.updated_at collate "C" < excluded.updated_at collate "C"
    returning 1
  )
  select count(*) into n_applied from written;

  select coalesce(jsonb_agg(jsonb_build_object(
           'kind', t.kind, 'id', t.id, 'data', t.data, 'updated_at', t.updated_at,
           'deleted', t.deleted, 'server_updated_at', t.server_updated_at)), '[]'::jsonb)
    into newer
  from public.records t
  join jsonb_to_recordset(rows) as r(kind text, id text, updated_at text)
    on t.user_id = uid and t.kind = r.kind and t.id = r.id
  where t.updated_at collate "C" > r.updated_at collate "C";

  return jsonb_build_object('applied', n_applied, 'conflicts', newer);
end;
$$;

revoke all on function public.push_records(jsonb) from public, anon;
grant execute on function public.push_records(jsonb) to authenticated;
