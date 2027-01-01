-- XBOT platform schema. Run in the bot Supabase project (plauirucfbipbzngeshc).
create table if not exists public.xbot_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
create table if not exists public.xbot_accounts (
  id text primary key, fingerprint text unique, recovery_hash text not null,
  referral_code text unique not null, referred_by text,
  trial_ends_at timestamptz, paid_until timestamptz, extra_numbers int not null default 0, paid_number text,
  created_at timestamptz not null default now());
create table if not exists public.xbot_sessions (
  id text primary key, account_id text not null, number text, status text not null default 'pairing',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table if not exists public.xbot_auth (
  session_id text not null, key text not null, value jsonb not null,
  updated_at timestamptz not null default now(), primary key (session_id, key));
create table if not exists public.xbot_payments (
  id text primary key, account_id text not null, bundle_id text, amount_tzs numeric, phone text,
  status text not null default 'pending', provider_ref text, created_at timestamptz not null default now());
create table if not exists public.xbot_referrals (
  id bigint generated always as identity primary key, referrer_id text not null, referee_id text unique not null,
  rewarded boolean not null default false, created_at timestamptz not null default now());
alter table public.xbot_settings enable row level security;
alter table public.xbot_accounts enable row level security;
alter table public.xbot_sessions enable row level security;
alter table public.xbot_auth enable row level security;
alter table public.xbot_payments enable row level security;
alter table public.xbot_referrals enable row level security;
grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
alter default privileges in schema public grant all privileges on tables to service_role;
alter default privileges in schema public grant all privileges on sequences to service_role;
