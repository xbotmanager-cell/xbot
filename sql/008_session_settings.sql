-- XBOT per-session settings: every deployed number/session has its own
-- settings, keyed by sessionId inside these maps. One user changing a
-- setting never changes another user's bot.
-- Run once in the bot Supabase project (plauirucfbipbzngeshc).
-- Code works before this runs (defaults in src/config.js); this seeds rows.
insert into public.xbot_settings (key, value) values
  ('session_settings', '{}'::jsonb),
  ('session_toggles', '{}'::jsonb),
  ('session_branding', '{}'::jsonb),
  ('session_call_answer', '{}'::jsonb),
  ('session_moderation_action', '{}'::jsonb)
on conflict (key) do nothing;
