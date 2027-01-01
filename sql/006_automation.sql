-- XBOT anti + auto automation defaults.
-- Run once in the bot Supabase project (plauirucfbipbzngeshc).
-- All toggles/data live in xbot_settings; code also works before this runs
-- (defaults in src/automation.js), this just seeds editable rows.
insert into public.xbot_settings (key, value) values
  ('session_toggles', '{}'::jsonb),
  ('bad_words', '["fuck","shit","bitch","bastard","asshole","kuma","mboo","mkundu","malaya","kahaba","pumbavu"]'::jsonb),
  ('warn_limit', '3'::jsonb),
  ('flood_limit', '8'::jsonb),
  ('spam_limit', '3'::jsonb),
  ('tag_limit', '5'::jsonb),
  ('scheduled_messages', '[]'::jsonb),
  ('reminders', '[]'::jsonb),
  ('analytics', '{}'::jsonb),
  ('group_welcome_text', '{}'::jsonb),
  ('group_goodbye_text', '{}'::jsonb),
  ('group_rules', '{}'::jsonb)
on conflict (key) do nothing;
