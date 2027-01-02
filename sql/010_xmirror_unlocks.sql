-- Xmirror paid unlocks: per-session feature expiry + pack payments.
-- Viewing packs expire in 7 days; 'send' (TZS 50,000) is stored as
-- 'forever' and never expires.
-- Stored in xbot_settings (Supabase): xmirror_unlocks[sessionId][feature]
-- = ISO expiry or 'forever'; xmirror_payments[paymentId] = payment record.
-- Secret mirror rows (kind secret:<feature>) live in xmirror_events and
-- are withheld by the API until the feature is unlocked.
insert into public.xbot_settings (key, value) values
  ('xmirror_unlocks', '{}'::jsonb),
  ('xmirror_payments', '{}'::jsonb)
on conflict (key) do nothing;
