export function loadConfig(env = process.env) {
  const cfg = {
    supabaseUrl: (env.SUPABASE_URL || '').trim().replace(/\/$/, ''),
    supabaseKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    harakaKey: (env.HARAKAPAY_API_KEY || '').trim(),
    groqApiKey: (env.GROQ_API_KEY || '').trim(),
    adminKey: (env.ADMIN_KEY || '').trim(),
    port: Number(env.PORT || 3000),
  };
  const missing = [];
  if (!cfg.supabaseUrl) missing.push('SUPABASE_URL');
  if (!cfg.supabaseKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) throw new Error(`Missing env: ${missing.join(', ')}`);
  if (cfg.supabaseKey.startsWith('sb_publishable_')) throw new Error('SUPABASE_SERVICE_ROLE_KEY must be secret/service_role, not publishable');
  return cfg;
}

// Defaults only. Real values live in Supabase xbot_settings (admin editable).
export const DEFAULT_SETTINGS = {
  trial_days: 3,
  referral_reward_days: 7,
  free_numbers: 1,
  prefix: '.',
  bot_name: 'XBOT',
  owner_name: 'MICKNELLA',
  version: '1.0.0',
  site_domain: 'xbot.lupinverse.site',
  // Main WhatsApp channel: every deployed bot auto-follows + auto-reacts.
  main_channel: { invite: 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', jid: null, name: 'XBOT' },
  follow_channels: [], // admin-added channels [{invite,jid,name}]
  auto_react: { enabled: true, emoji: '❤️' },
  bundles: [
    { id: 'day', label: 'Siku 1', days: 1, price_tzs: 1000, extra_numbers: 1 },
    { id: 'week', label: 'Wiki 1', days: 7, price_tzs: 5000, extra_numbers: 2 },
    { id: 'month', label: 'Mwezi 1', days: 30, price_tzs: 15000, extra_numbers: 5 },
  ],
};
