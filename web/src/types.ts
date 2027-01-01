export type TrialState = 'not_started' | 'trial' | 'paid' | 'expired';

export interface Account {
  id: string;
  referral_code: string;
  trial_ends_at: string | null;
  trial_started: boolean;
  trial_state: TrialState;
  paid_until: string | null;
  extra_numbers: number;
  paid_number: string | null;
  phone: string | null;
  created_at: string | null;
  active: boolean;
  allowed_numbers: number;
}

export interface LiveSessionInfo {
  status: string;
  number: string | null;
  qr: string | null;
  qr_seq?: number;
  qr_updated_at?: number | null;
  pairingCode: string | null;
  pairing_code: string | null;
  pairing_error: string | null;
  error: string | null;
}

export interface BotSession {
  id: string;
  account_id: string;
  number: string | null;
  status: string;
  service_id?: string | null;
  created_at?: string;
  updated_at?: string;
  live?: LiveSessionInfo;
  live_status?: string;
}

export interface Bundle {
  id: string;
  label?: string;
  name?: string;
  days: number;
  price_tzs: number;
  price?: number;
  extra_numbers?: number;
  description?: string;
  active?: boolean;
  featured?: boolean;
}

export interface Receipt {
  id: string;
  receipt_no: string;
  bundle_id: string;
  bundle: string;
  days: number;
  amount_tzs: number;
  phone: string;
  paid_number: string;
  paid_until: string | null;
  extra_numbers: number;
  provider_ref: string | null;
  status: string;
  date: string;
}

export interface PaymentRecord {
  id: string;
  account_id: string;
  bundle_id: string;
  bundle_label?: string;
  amount_tzs: number;
  phone: string;
  status: string;
  provider_ref?: string | null;
  created_at?: string;
  receipt?: Receipt | null;
}

export interface ReferralEntry {
  id: string | number;
  referee_short: string;
  registered?: boolean;
  payment_status?: 'paid' | 'pending';
  rewarded: boolean;
  reward_days?: number;
  created_at: string | null;
}

export interface ReferralSummary {
  code: string;
  referral_code?: string;
  campaign_enabled?: boolean;
  require_paid?: boolean;
  max_rewards?: number;
  note?: string;
  invited: number;
  pending?: number;
  paid?: number;
  rewarded: number;
  reward_days: number;
  earned_days: number;
  referrals?: ReferralEntry[];
}

export interface NotificationItem {
  id: string;
  type:
    | 'bot_connected'
    | 'bot_disconnected'
    | 'trial_started'
    | 'subscription_expiring'
    | 'payment_paid'
    | 'payment_failed'
    | 'referral_reward'
    | 'info';
  title: string;
  message: string;
  read: boolean;
  created_at: string;
}

export interface BotEventItem {
  id: string;
  session_id: string | null;
  type: 'pairing' | 'deployed' | 'connected' | 'disconnected' | 'expired' | 'info';
  title: string;
  message: string;
  number: string | null;
  created_at: string;
}

export interface NotificationPreferences {
  bot_events: boolean;
  payment_alerts: boolean;
  expiry_reminders: boolean;
  referral_alerts: boolean;
}

export interface ChannelEntry {
  invite: string;
  jid?: string | null;
  name?: string | null;
}

export interface GameInfo {
  slug: string;
  command: string;
  name: string;
  icon: string;
  tag: string;
}

export interface PlatformMeta {
  bot_name: string;
  owner_name: string;
  version: string;
  site_domain: string;
  logo_url?: string;
  theme_accent?: 'cyan' | 'violet' | 'blue' | 'emerald' | 'amber';
  prefix: string;
  command_count: number;
  trial_days: number;
  trial_enabled?: boolean;
  trial_activation_mode?: 'first_connect' | 'manual';
  trial_expiry_behavior?: 'pause' | 'disconnect';
  referral_enabled?: boolean;
  referral_reward_days: number;
  referral_max_rewards?: number;
  referral_require_paid?: boolean;
  referral_note?: string;
  free_numbers: number;
  maintenance_mode?: boolean;
  maintenance_message?: string;
  notifications_enabled?: boolean;
  feature_games?: boolean;
  feature_referrals?: boolean;
  feature_qr?: boolean;
  feature_pairing_code?: boolean;
  main_channel: ChannelEntry | null;
  auto_react: { enabled: boolean; emoji: string };
  payment_configured: boolean;
  ai_configured: boolean;
  games: GameInfo[];
}

export interface AdminAuthStatus {
  configured: boolean;
  env_configured: boolean;
  authenticated: boolean;
  owner_name: string;
}

export interface AdminReferralRow {
  id: string | number;
  referrer_id: string;
  referrer_code: string;
  referee_id: string;
  referee_number: string | null;
  rewarded: boolean;
  reward_days: number;
  created_at: string | null;
}

export interface AdminService {
  id: string;
  status?: string;
  capacity?: number;
  session_count?: number;
  active_sessions?: number;
  connected_sessions?: number;
  last_heartbeat_at?: string;
  alive?: boolean;
  self?: boolean;
}

export interface AdminOverview {
  accounts: Account[];
  sessions: BotSession[];
  payments: PaymentRecord[];
  referrals: AdminReferralRow[];
  revenue_tzs: number;
  services?: AdminService[];
  service_id?: string | null;
  settings: Record<string, unknown>;
}
