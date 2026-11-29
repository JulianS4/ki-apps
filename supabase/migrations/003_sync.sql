-- Life OS · Paket 3: every 15 minutes the server fetches Notion and Google Kalender by itself.
-- Run once in Supabase → SQL Editor, after the server function "lifeos" has the secrets
-- NOTION_TOKEN and GCAL_ICS_URL (see docs/automatik.md). Before running, replace:
--   PROJEKT   with your project reference (the part before .supabase.co)
--   lo_…      with an API key from Life OS that only has the right "Abgleich starten"
-- The key is kept encrypted in Supabase Vault, not in the schedule itself.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- the key for the schedule (running this again with a new key replaces it)
select vault.create_secret('lo_…', 'lifeos_sync_key')
where not exists (select 1 from vault.secrets where name = 'lifeos_sync_key');
select vault.update_secret(id, 'lo_…') from vault.secrets where name = 'lifeos_sync_key';

select cron.unschedule('lifeos-sync') where exists (select 1 from cron.job where jobname = 'lifeos-sync');
select cron.schedule('lifeos-sync', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://PROJEKT.supabase.co/functions/v1/lifeos/sync',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lifeos_sync_key'),
      'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000);
$$);

-- Run the fetch right now once (instead of waiting up to 15 minutes):
--   select net.http_post(url := 'https://PROJEKT.supabase.co/functions/v1/lifeos/sync',
--     headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'lifeos_sync_key'), 'Content-Type', 'application/json'),
--     body := '{}'::jsonb, timeout_milliseconds := 60000);
-- The answer: select status_code, content from net._http_response order by created desc limit 1;
