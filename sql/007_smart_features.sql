-- XBOT smart features defaults (birthdays, channel post scheduler, AI memory).
-- Run once in the bot Supabase project (plauirucfbipbzngeshc).
-- Code works before this runs (defaults in src/config.js); this seeds rows.
insert into public.xbot_settings (key, value) values
  ('birthdays', '[]'::jsonb),
  ('channel_posts', '[]'::jsonb),
  ('ai_memory', '{}'::jsonb)
on conflict (key) do nothing;
