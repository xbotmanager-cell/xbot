-- XBOT multi-service (many Render services, one Supabase).
-- Run once in the bot Supabase project (plauirucfbipbzngeshc).
-- Each Render service sets SERVICE_ID=xbot-1 / xbot-2 / ... and heartbeats
-- here; sessions are leased to one service at a time (service_id +
-- lease_expires_at). A dead service's leases expire and another service
-- takes its sessions over. Pairing code/QR/method live on the session row
-- so any service can answer the website while another runs the socket.
create table if not exists public.xbot_services (
  id text primary key,
  status text not null default 'online',
  capacity int not null default 50,
  session_count int not null default 0,
  last_heartbeat_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now());
alter table public.xbot_sessions add column if not exists service_id text;
alter table public.xbot_sessions add column if not exists lease_expires_at timestamptz;
alter table public.xbot_sessions add column if not exists method text;
alter table public.xbot_sessions add column if not exists pairing_code text;
alter table public.xbot_sessions add column if not exists qr text;
alter table public.xbot_sessions add column if not exists pairing_error text;
create index if not exists xbot_sessions_service_idx on public.xbot_sessions (service_id, status);
create index if not exists xbot_sessions_lease_idx on public.xbot_sessions (lease_expires_at);
alter table public.xbot_services enable row level security;
grant all privileges on public.xbot_services to service_role;
grant all privileges on public.xbot_sessions to service_role;
