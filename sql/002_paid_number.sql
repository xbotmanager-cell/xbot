-- Remember the number that paid, per account (run once in bot Supabase project).
alter table public.xbot_accounts add column if not exists paid_number text;
