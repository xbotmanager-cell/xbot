-- Dedupe: processed WhatsApp message ids (run once in bot Supabase project).
create table if not exists public.xbot_processed (
  id text primary key, session_id text, message_id text,
  created_at timestamptz not null default now());
alter table public.xbot_processed enable row level security;
grant all privileges on public.xbot_processed to service_role;
