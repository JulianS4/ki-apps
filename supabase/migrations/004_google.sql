-- Life OS · Paket 5: the Google sign-in for Fitbit data (Google Health API).
-- Run once in Supabase → SQL Editor. Safe to run again.
-- The refresh token stays on the server: no policy for signed-in users, only the server
-- function (service role) reads and writes it.
create table if not exists public.google_tokens (
  user_id       uuid        primary key references auth.users (id) on delete cascade,
  refresh_token text        not null,
  scopes        text        not null default '',
  updated_at    timestamptz not null default now()
);
alter table public.google_tokens enable row level security;
revoke all on public.google_tokens from public, anon, authenticated;
grant select, insert, update, delete on public.google_tokens to service_role;
