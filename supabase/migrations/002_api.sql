-- Life OS · Phase 4: own API keys for other tools (Claude, Shortcuts, scripts).
-- Run once in Supabase → SQL Editor, after 001_kv.sql. Safe to run again.

-- The server function reads the data with the service role; newer projects do not grant
-- that role access to new tables by default. Writes go through kv_api_put below.
grant select on public.kv to service_role;

-- Keys: only a SHA-256 hash is stored; the key itself is shown once in the app.
create table if not exists public.api_keys (
  id           uuid        primary key default gen_random_uuid(),
  user_id      uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  name         text        not null check (char_length(name) between 1 and 60),
  prefix       text        not null check (char_length(prefix) between 4 and 12),
  hash         text        not null unique check (hash ~ '^[0-9a-f]{64}$'),
  scopes       text[]      not null default '{}',
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at   timestamptz
);
create index if not exists api_keys_user on public.api_keys (user_id);

alter table public.api_keys enable row level security;
drop policy if exists "api_keys: own" on public.api_keys;
create policy "api_keys: own" on public.api_keys
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
revoke all on public.api_keys from anon;
grant select, insert, update (name, scopes, revoked_at) on public.api_keys to authenticated;

-- Every API call, for the rate limit and so you can see what a tool did. Kept 30 days.
create table if not exists public.api_log (
  id      bigint      generated always as identity primary key,
  key_id  uuid        not null references public.api_keys (id) on delete cascade,
  user_id uuid        not null references auth.users (id) on delete cascade,
  at      timestamptz not null default now(),
  method  text        not null,
  path    text        not null,
  status  int
);
create index if not exists api_log_key_at on public.api_log (key_id, at desc);
alter table public.api_log enable row level security;
drop policy if exists "api_log: own" on public.api_log;
create policy "api_log: own" on public.api_log for select to authenticated using (auth.uid() = user_id);
revoke all on public.api_log from anon;
grant select on public.api_log to authenticated;

-- Called by the server function only: checks a key's hash, logs the call, applies the limit.
create or replace function public.api_auth(key_hash text, req_method text, req_path text, per_minute int default 60)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  k public.api_keys;
  recent int;
begin
  select * into k from public.api_keys where hash = key_hash and revoked_at is null;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  select count(*) into recent from public.api_log where key_id = k.id and at > now() - interval '1 minute';
  insert into public.api_log (key_id, user_id, method, path, status)
  values (k.id, k.user_id, left(req_method, 10), left(req_path, 200), case when recent >= per_minute then 429 else null end);
  update public.api_keys set last_used_at = now() where id = k.id;
  if random() < 0.01 then
    delete from public.api_log where at < now() - interval '30 days';
  end if;
  return jsonb_build_object('ok', true, 'user_id', k.user_id, 'key_id', k.id, 'scopes', to_jsonb(k.scopes), 'limited', recent >= per_minute);
end;
$$;
revoke all on function public.api_auth(text, text, text, int) from public, anon, authenticated;
grant execute on function public.api_auth(text, text, text, int) to service_role;

-- Called by the server function only: one key written on the revision it was read at
-- (base 0 = new key), like kv_push. Returns the new revision, or null on a conflict.
create or replace function public.kv_api_put(uid uuid, k text, val jsonb, base bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  cur bigint;
  nrev bigint;
begin
  select rev into cur from public.kv where user_id = uid and key = k for update;
  if found and cur <> coalesce(base, 0) then
    return null;
  end if;
  nrev := nextval('public.kv_rev_seq');
  insert into public.kv (user_id, key, value, deleted, rev, updated_at)
  values (uid, k, val, false, nrev, now())
  on conflict (user_id, key) do update
    set value = excluded.value, deleted = false, rev = excluded.rev, updated_at = excluded.updated_at;
  return nrev;
end;
$$;
revoke all on function public.kv_api_put(uuid, text, jsonb, bigint) from public, anon, authenticated;
grant execute on function public.kv_api_put(uuid, text, jsonb, bigint) to service_role;
