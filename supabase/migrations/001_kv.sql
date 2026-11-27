-- Life OS · Phase 1: one row per stored key and user, with a revision for the sync.
-- Run once in Supabase → SQL Editor. Safe to run again.

create sequence if not exists public.kv_rev_seq;

create table if not exists public.kv (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  key        text        not null check (char_length(key) between 1 and 200),
  value      jsonb,
  deleted    boolean     not null default false,
  rev        bigint      not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);
create index if not exists kv_user_rev on public.kv (user_id, rev);

-- Only the signed-in owner sees and writes their rows.
alter table public.kv enable row level security;
drop policy if exists "kv: own rows" on public.kv;
create policy "kv: own rows" on public.kv
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
revoke all on public.kv from anon;
grant select, insert, update on public.kv to authenticated;
grant usage on sequence public.kv_rev_seq to authenticated;

-- Push: each row lands only on the revision it was based on (base = 0 for a new key);
-- otherwise it comes back as a conflict and the app merges with the newer server row first.
create or replace function public.kv_push(rows jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  r jsonb;
  uid uuid := auth.uid();
  cur bigint;
  nrev bigint;
  out jsonb := '[]'::jsonb;
begin
  if uid is null then
    raise exception 'not signed in';
  end if;
  for r in select * from jsonb_array_elements(rows) loop
    select k.rev into cur from public.kv k where k.user_id = uid and k.key = r->>'key' for update;
    if found and cur <> coalesce((r->>'base')::bigint, 0) then
      out := out || jsonb_build_array(jsonb_build_object('key', r->>'key', 'conflict', true));
    else
      nrev := nextval('public.kv_rev_seq');
      insert into public.kv (user_id, key, value, deleted, rev, updated_at)
      values (uid, r->>'key', case when coalesce((r->>'deleted')::boolean, false) then null else r->'value' end,
              coalesce((r->>'deleted')::boolean, false), nrev, now())
      on conflict (user_id, key) do update
        set value = excluded.value, deleted = excluded.deleted, rev = excluded.rev, updated_at = excluded.updated_at;
      out := out || jsonb_build_array(jsonb_build_object('key', r->>'key', 'rev', nrev));
    end if;
  end loop;
  return out;
end;
$$;
revoke all on function public.kv_push(jsonb) from public, anon;
grant execute on function public.kv_push(jsonb) to authenticated;
