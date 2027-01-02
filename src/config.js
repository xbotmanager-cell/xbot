export function loadConfig(env = process.env) {
  const cfg = {
    supabaseUrl: (env.SUPABASE_URL || '').trim().replace(/\/$/, ''),
    supabaseKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    harakaKey: (env.HARAKAPAY_API_KEY || '').trim(),
    groqApiKey: (env.GROQ_API_KEY || '').trim(),
    adminKey: (env.ADMIN_KEY || '').trim(),
    apiKey: (env.XBOT_API_KEY || '').trim(), // server-to-server (Roster)
    // Multi-service: every Render service gets its own id (xbot-1, xbot-2…)
    // and shares the same Supabase. Sessions are leased per service.
    serviceId: (env.SERVICE_ID || env.RENDER_SERVICE_NAME || 'xbot-1').trim(),
    serviceCapacity: Math.max(1, Number(env.SERVICE_CAPACITY || 50) || 50),
    port: Number(env.PORT || 3000),
  };
  const missing = [];
  if (!cfg.supabaseUrl) missing.push('SUPABASE_URL');
  if (!cfg.supabaseKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length) throw new Error(`Missing env: ${missing.join(', ')} — XBOT is Supabase-only, no memory/disk fallback`);
  if (cfg.supabaseKey.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY must be secret/service_role, not publishable');
  }
  return cfg;
}

// Defaults only. Real values live in Supabase xbot_settings (admin editable).
export const DEFAULT_SETTINGS = {
  // Subscription & Trial rules
  trial_days: 3,
  trial_enabled: true,
  trial_activation_mode: 'first_connect', // 'first_connect' | 'manual'
  trial_expiry_behavior: 'pause', // 'pause' | 'disconnect'
  free_numbers: 1,
  // Referral campaign rules
  referral_enabled: true,
  referral_reward_days: 7,
  referral_max_rewards: 0, // 0 = unlimited
  referral_require_paid: true,
  referral_note: '',
  // Platform branding & features
  bot_name: 'XBOT',
  owner_name: 'MICKNELLA',
  version: '1.0.0',
  site_domain: 'xbot.lupinverse.site',
  logo_url: '',
  theme_accent: 'cyan', // 'cyan' | 'violet' | 'blue' | 'emerald' | 'amber'
  maintenance_mode: false,
  maintenance_message: 'Mfumo upo kwenye matengenezo mafupi. Tafadhali jaribu tena baadaye.',
  notifications_enabled: true,
  feature_games: true,
  feature_referrals: true,
  feature_qr: true,
  feature_pairing_code: true,
  // Bot configuration
  prefix: '.',
  max_download_mb: 50,
  buttons_enabled: false, // OFF until owner runs .buttons on
  antidelete: true,
  // Anti + auto automation (per-group/per-session toggles in Supabase)
  session_toggles: {},
  session_settings: {}, // per-session prefix/buttons/mode/bans/limits/words/texts
  session_branding: {},
  session_call_answer: {},
  session_moderation_action: {},
  warn_limit: 3,
  flood_limit: 8,
  spam_limit: 3,
  tag_limit: 5,
  autoreact_emoji: '❤️',
  scheduled_messages: [],
  reminders: [],
  birthdays: [],
  channel_posts: [],
  ai_memory: {},
  analytics: {},
  disabled_commands: [],
  empowered_numbers: [], // .empower super admins (Supabase xbot_settings)
  main_channel: { invite: 'https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W', jid: null, name: 'XBOT' },
  follow_channels: [],
  // Auto-react is channel-only; all other auto features OFF by default except antidelete.
  auto_react: { enabled: true, emojis: ['❤️','🔥','👏','😍','🎉','💯','🙌','😂','🤩','👍','⚡','🏆','💪','🥳','😎','🚀','⭐','💥','🫡','👑'] },
  bundles: [
    { id: 'day', label: 'Siku 1', days: 1, price_tzs: 1000, extra_numbers: 1, description: 'Ufikiaji kamili wa siku moja.', active: true, featured: false },
    { id: 'week', label: 'Wiki 1', days: 7, price_tzs: 5000, extra_numbers: 2, description: 'Chaguo maarufu kwa matumizi ya kila siku.', active: true, featured: true },
    { id: 'month', label: 'Mwezi 1', days: 30, price_tzs: 15000, extra_numbers: 5, description: 'Nafasi nyingi zaidi na thamani bora kwa mwezi.', active: true, featured: false },
  ],
};
