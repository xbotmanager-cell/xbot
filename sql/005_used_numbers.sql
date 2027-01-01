-- XBOT used numbers: a number gets ONE free trial ever. When trial days
-- end the session dies, and the same number cannot pair again free --
-- it must pay. Run once in the bot Supabase project (plauirucfbipbzngeshc).
create table if not exists public.xbot_used_numbers (
  number text primary key,
  account_id text,
  last_account_id text,
  first_paired_at timestamptz not null default now(),
  last_paired_at timestamptz not null default now(),
  trial_ends_at timestamptz,
  pair_count int not null default 1,
  updated_at timestamptz not null default now());
create index if not exists xbot_used_numbers_trial_idx on public.xbot_used_numbers (trial_ends_at);
alter table public.xbot_used_numbers enable row level security;
grant all privileges on public.xbot_used_numbers to service_role;

-- Backfill from existing sessions/accounts so numbers that already used
-- their trial are marked used immediately.
insert into public.xbot_used_numbers (number, account_id, last_account_id, first_paired_at, last_paired_at, trial_ends_at, pair_count)
select s.number, s.account_id, s.account_id, min(s.created_at), max(s.created_at), max(a.trial_ends_at), count(*)
from public.xbot_sessions s
left join public.xbot_accounts a on a.id = s.account_id
where s.number is not null and s.number <> ''
group by s.number, s.account_id
on conflict (number) do nothing;
