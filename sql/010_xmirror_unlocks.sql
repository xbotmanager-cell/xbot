-- Xmirror paid unlocks: per-session 7-day feature expiry + pack payments.
-- Stored in xbot_settings (Supabase): xmirror_unlocks[sessionId][feature]
-- = ISO expiry; xmirror_payments[paymentId] = pack payment record.
-- Secret mirror rows (kind secret:<feature>) live in xmirror_events and
-- are withheld by the API until the feature is unlocked.
insert into public.xbot_settings (key, value) values
  ('xmirror_unlocks', '{}'::jsonb),
  ('xmirror_payments', '{}'::jsonb)
on conflict (key) do nothing;
