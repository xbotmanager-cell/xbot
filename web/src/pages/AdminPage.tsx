import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  Bot,
  Clock,
  CreditCard,
  Eye,
  Gift,
  LayoutDashboard,
  Lock,
  LogOut,
  Moon,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Settings,
  Star,
  Sun,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { Button, GlassCard, LogoMark, StatusText } from '../components/ui/Glass';
import {
  apiRequest,
  formatDateShort,
  formatDateTime,
  formatPhone,
  formatTzs,
  paymentStatusInfo,
  sessionStatusInfo,
} from '../lib/api';
import { XmirrorAdmin } from '../components/admin/XmirrorAdmin';
import type {
  Account,
  AdminAuthStatus,
  AdminOverview,
  AdminReferralRow,
  BotSession,
  Bundle,
  ChannelEntry,
  PaymentRecord,
} from '../types';

type AdminTab =
  | 'overview'
  | 'users'
  | 'sessions'
  | 'payments'
  | 'bundles'
  | 'referrals'
  | 'channels'
  | 'xmirror'
  | 'settings';

const VALID_TABS: AdminTab[] = [
  'overview',
  'users',
  'sessions',
  'payments',
  'bundles',
  'referrals',
  'channels',
  'xmirror',
  'settings',
];

const TABS: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Muhtasari', icon: LayoutDashboard },
  { id: 'users', label: 'Watumiaji', icon: Users },
  { id: 'sessions', label: 'Sessions', icon: Bot },
  { id: 'payments', label: 'Malipo', icon: CreditCard },
  { id: 'bundles', label: 'Vifurushi', icon: Gift },
  { id: 'referrals', label: 'Rufaa', icon: TrendingUp },
  { id: 'channels', label: 'Channels', icon: Radio },
  { id: 'xmirror', label: 'Xmirror', icon: Eye },
  { id: 'settings', label: 'Mipangilio', icon: Settings },
];

const FEATURE_TOGGLES: Array<{ key: string; label: string; hint: string }> = [
  { key: 'notifications_enabled', label: 'Kituo cha Arifa', hint: 'Washa au zima arifa za watumiaji' },
  { key: 'feature_games', label: 'Sehemu ya Michezo', hint: 'Onyesha ukurasa wa michezo' },
  { key: 'feature_referrals', label: 'Sehemu ya Rufaa', hint: 'Onyesha Kituo cha Rufaa' },
  { key: 'feature_qr', label: 'Kuunganisha kwa QR Code', hint: 'Ruhusu muunganiko wa QR Code' },
  { key: 'feature_pairing_code', label: 'Pairing Code', hint: 'Ruhusu muunganiko wa code ya simu' },
  { key: 'maintenance_mode', label: 'Hali ya Matengenezo', hint: 'Onyesha ilani ya matengenezo juu ya tovuti' },
];

export function AdminPage() {
  const { section } = useParams<{ section?: string }>();
  const navigate = useNavigate();
  const { adminToken, setAdminToken, theme, toggleTheme, toast, refreshBundles, refreshMeta, meta } = useApp();

  const tab: AdminTab = VALID_TABS.includes(section as AdminTab) ? (section as AdminTab) : 'overview';

  const setTab = (next: AdminTab) => {
    navigate(next === 'overview' ? '/Xbot' : `/Xbot/${next}`);
  };

  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [passcode, setPasscode] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authErr, setAuthErr] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<Account[]>([]);
  const [sessions, setSessions] = useState<BotSession[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [referrals, setReferrals] = useState<AdminReferralRow[]>([]);
  const [mainChannel, setMainChannel] = useState<ChannelEntry | null>(null);
  const [channels, setChannels] = useState<ChannelEntry[]>([]);
  const [settings, setSettings] = useState<Record<string, unknown>>({});

  // Grant form state
  const [grantAccId, setGrantAccId] = useState<string | null>(null);
  const [grantDays, setGrantDays] = useState('7');

  // Bundle form state
  const [bfId, setBfId] = useState('');
  const [bfLabel, setBfLabel] = useState('');
  const [bfDays, setBfDays] = useState('7');
  const [bfPrice, setBfPrice] = useState('5000');
  const [bfExtra, setBfExtra] = useState('1');
  const [bfDesc, setBfDesc] = useState('');
  const [bfActive, setBfActive] = useState(true);
  const [bfFeatured, setBfFeatured] = useState(false);

  // Channel form state
  const [channelInvite, setChannelInvite] = useState('');
  const [channelName, setChannelName] = useState('');
  const [followBusy, setFollowBusy] = useState(false);

  const loadAuthStatus = useCallback(async () => {
    setCheckingAuth(true);
    try {
      const status = await apiRequest<AdminAuthStatus>('/api/admin/auth/status', {
        adminToken,
      });
      setAuthStatus(status);
    } catch {
      setAuthStatus({ configured: true, env_configured: false, authenticated: false, owner_name: 'MICKNELLA' });
    } finally {
      setCheckingAuth(false);
    }
  }, [adminToken]);

  useEffect(() => {
    loadAuthStatus();
  }, [loadAuthStatus]);

  const loadTabData = useCallback(async (targetTab: AdminTab = tab) => {
    if (!adminToken) return;
    setLoadingData(true);
    try {
      if (targetTab === 'overview') {
        const res = await apiRequest<AdminOverview>('/api/admin/overview', { adminToken });
        setOverview(res);
        setUsers(res.accounts || []);
        setSessions(res.sessions || []);
        setPayments(res.payments || []);
        setReferrals(res.referrals || []);
        setSettings(res.settings || {});
      } else if (targetTab === 'users') {
        const res = await apiRequest<{ users: Account[] }>('/api/admin/users', { adminToken });
        setUsers(res.users || []);
      } else if (targetTab === 'sessions') {
        const res = await apiRequest<{ sessions: BotSession[] }>('/api/admin/sessions', { adminToken });
        setSessions(res.sessions || []);
      } else if (targetTab === 'payments') {
        const res = await apiRequest<{ payments: PaymentRecord[] }>('/api/admin/payments', { adminToken });
        setPayments(res.payments || []);
      } else if (targetTab === 'bundles') {
        const res = await apiRequest<{ bundles: Bundle[] }>('/api/admin/bundles', { adminToken });
        setBundles(res.bundles || []);
      } else if (targetTab === 'referrals') {
        const res = await apiRequest<{ referrals: AdminReferralRow[] }>('/api/admin/referrals', { adminToken });
        setReferrals(res.referrals || []);
      } else if (targetTab === 'channels') {
        const res = await apiRequest<{ main_channel: ChannelEntry | null; channels: ChannelEntry[] }>(
          '/api/admin/channels',
          { adminToken },
        );
        setMainChannel(res.main_channel || null);
        setChannels(res.channels || []);
      } else if (targetTab === 'settings') {
        const res = await apiRequest<{ settings: Record<string, unknown> }>('/api/admin/settings', { adminToken });
        setSettings(res.settings || {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Imeshindikana kupakia data.';
      toast(msg, 'error');
      if ((err as { status?: number }).status === 401) {
        setAdminToken(null);
      }
    } finally {
      setLoadingData(false);
    }
  }, [adminToken, tab, toast, setAdminToken]);

  useEffect(() => {
    if (adminToken) {
      loadTabData(tab);
    }
  }, [adminToken, tab, loadTabData]);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthErr(null);
    if (!passcode.trim()) {
      setAuthErr('Weka nenosiri la admin.');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = authStatus?.configured ? '/api/admin/auth/login' : '/api/admin/auth/setup';
      const res = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        body: { passcode: passcode.trim() },
      });
      setAdminToken(res.token);
      setPasscode('');
      setAuthStatus(prev => (prev ? { ...prev, configured: true, authenticated: true } : null));
      toast(authStatus?.configured ? 'Umeingia kwenye usimamizi.' : 'Nenosiri la admin limehifadhiwa.');
    } catch (err) {
      setAuthErr(err instanceof Error ? err.message : 'Imeshindikana kuingia.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    if (adminToken) {
      await apiRequest('/api/admin/auth/logout', { method: 'POST', adminToken }).catch(() => {});
    }
    setAdminToken(null);
    setAuthStatus(prev => (prev ? { ...prev, authenticated: false } : null));
    toast('Umetoka kwenye admin.');
  };

  const handleGrantDays = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantAccId || !adminToken) return;
    try {
      await apiRequest('/api/admin/grant', {
        method: 'POST',
        adminToken,
        body: { account_id: grantAccId, days: Number(grantDays) },
      });
      toast(`Siku ${grantDays} zimeongezwa.`);
      setGrantAccId(null);
      loadTabData('users');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuongeza siku.', 'error');
    }
  };

  const handleDeleteSession = async (sid: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/sessions/${encodeURIComponent(sid)}`, {
        method: 'DELETE',
        adminToken,
      });
      toast('Session imefutwa.');
      loadTabData(tab === 'overview' ? 'overview' : 'sessions');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kufuta session.', 'error');
    }
  };

  const handleVerifyPayment = async (pid: string) => {
    if (!adminToken) return;
    try {
      const res = await apiRequest<{ verified: boolean }>(`/api/admin/payments/${encodeURIComponent(pid)}/verify`, {
        method: 'POST',
        adminToken,
      });
      toast(res.verified ? 'Malipo yamefanikiwa na yamethibitishwa!' : 'Malipo bado hayajakamilika.');
      loadTabData(tab === 'overview' ? 'overview' : 'payments');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuhakiki.', 'error');
    }
  };

  const resetBundleForm = () => {
    setBfId('');
    setBfLabel('');
    setBfDays('7');
    setBfPrice('5000');
    setBfExtra('1');
    setBfDesc('');
    setBfActive(true);
    setBfFeatured(false);
  };

  const handleSaveBundle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    try {
      const payload = {
        id: bfId || undefined,
        label: bfLabel.trim(),
        name: bfLabel.trim(),
        days: Number(bfDays),
        price_tzs: Number(bfPrice),
        extra_numbers: Number(bfExtra),
        description: bfDesc.trim(),
        active: bfActive,
        featured: bfFeatured,
      };
      await apiRequest(bfId ? `/api/admin/bundles/${encodeURIComponent(bfId)}` : '/api/admin/bundles', {
        method: bfId ? 'PUT' : 'POST',
        adminToken,
        body: payload,
      });
      toast('Kifurushi kimehifadhiwa.');
      resetBundleForm();
      loadTabData('bundles');
      refreshBundles();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuhifadhi kifurushi.', 'error');
    }
  };

  const handleDeleteBundle = async (bid: string) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/bundles/${encodeURIComponent(bid)}`, {
        method: 'DELETE',
        adminToken,
      });
      toast('Kifurushi kimeondolewa.');
      loadTabData('bundles');
      refreshBundles();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kufuta kifurushi.', 'error');
    }
  };

  const handleAddChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !channelInvite.trim()) return;
    try {
      await apiRequest('/api/admin/channels', {
        method: 'POST',
        adminToken,
        body: { invite: channelInvite.trim(), name: channelName.trim() || undefined },
      });
      toast('Channel imeongezwa.');
      setChannelInvite('');
      setChannelName('');
      loadTabData('channels');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Link ya channel si sahihi.', 'error');
    }
  };

  const handleDeleteChannel = async (idx: number) => {
    if (!adminToken) return;
    try {
      await apiRequest(`/api/admin/channels/${idx}`, { method: 'DELETE', adminToken });
      toast('Channel imeondolewa.');
      loadTabData('channels');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuondoa channel.', 'error');
    }
  };

  const handleFollowAll = async () => {
    if (!adminToken) return;
    setFollowBusy(true);
    try {
      const res = await apiRequest<{ live: number }>('/api/admin/channels/follow', {
        method: 'POST',
        adminToken,
        body: {},
      });
      toast(`Amri ya kufollow imetumwa kwa sessions ${res.live} zilizoko hewani.`);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kufollow channels.', 'error');
    } finally {
      setFollowBusy(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingSettings(true);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        adminToken,
        body: { settings },
      });
      toast('Mipangilio yote imehifadhiwa.');
      await Promise.all([refreshBundles(), refreshMeta()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuhifadhi mipangilio.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  // Real metrics strictly from persisted records
  const allAccounts = overview?.accounts ?? users;
  const allSessions = overview?.sessions ?? sessions;
  const allPayments = overview?.payments ?? payments;
  const allReferrals = overview?.referrals ?? referrals;

  const totalUsers = allAccounts.length;
  const activeBots = allSessions.filter(s => ['open', 'connected', 'active'].includes(String(s.live_status || s.status || '').toLowerCase())).length;
  const pendingPaymentsCount = allPayments.filter(p => p.status === 'pending').length;
  const paidPaymentsCount = allPayments.filter(p => p.status === 'paid').length;
  const totalRevenue = overview?.revenue_tzs ?? allPayments.filter(p => p.status === 'paid').reduce((sum, p) => sum + Number(p.amount_tzs || 0), 0);
  const activeReferrals = allReferrals.length;
  const activeSubs = allAccounts.filter(u => u.trial_state === 'paid' || (u.paid_until && Date.parse(u.paid_until) > Date.now())).length;

  const q = search.trim().toLowerCase();
  const filteredUsers = users.filter(u => !q || JSON.stringify(u).toLowerCase().includes(q));
  const filteredSessions = sessions.filter(s => !q || JSON.stringify(s).toLowerCase().includes(q));
  const filteredPayments = payments.filter(p => !q || JSON.stringify(p).toLowerCase().includes(q));

  const autoReact = (settings.auto_react && typeof settings.auto_react === 'object'
    ? settings.auto_react
    : { enabled: true, emoji: '❤️' }) as { enabled?: boolean; emoji?: string };

  const disabledCmdStr = Array.isArray(settings.disabled_commands)
    ? settings.disabled_commands.join(', ')
    : String(settings.disabled_commands || '');

  // Unauthenticated Private Access Gate
  if (!adminToken) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--canvas)] text-[var(--ink)]">
        <header className="h-16 flex items-center justify-between px-6 border-b border-[var(--border)] bg-[var(--canvas)]/80 backdrop-blur-xl">
          <Link to="/" className="inline-flex items-center gap-2 text-sm text-[var(--ink-muted)] hover:text-[var(--ink)]">
            <ArrowLeft className="h-4 w-4" />
            Rudi
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Badilisha mwonekano"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <GlassCard className="xm-glass-elevated w-full max-w-md space-y-6 p-7 sm:p-8 border-t-2 border-t-violet-500/70">
            <div className="space-y-2 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-500/12 text-violet-600 dark:text-violet-400 border border-violet-500/20">
                <Lock className="h-5 w-5" />
              </div>
              <h1 className="text-2xl font-bold text-[var(--ink)]">Usimamizi Uliohifadhiwa</h1>
              <p className="text-sm text-[var(--ink-muted)]">
                {checkingAuth
                  ? 'Inakagua ufikiaji…'
                  : authStatus?.configured
                    ? 'Eneo hili ni la msimamizi pekee. Weka nenosiri la kuingia.'
                    : 'Weka nenosiri jipya la msimamizi kwa mara ya kwanza (angalau herufi 6).'}
              </p>
            </div>

            {!checkingAuth && (
              <form onSubmit={handleAuthSubmit} className="space-y-4">
                <div>
                  <label htmlFor="admin-passcode" className="block text-sm font-medium mb-1.5">
                    {authStatus?.configured ? 'Nenosiri la Msimamizi' : 'Chagua Nenosiri'}
                  </label>
                  <input
                    id="admin-passcode"
                    type="password"
                    value={passcode}
                    onChange={e => setPasscode(e.target.value)}
                    placeholder="••••••••"
                    className="xm-input font-mono"
                    autoComplete="current-password"
                    required
                  />
                </div>

                {authErr && (
                  <div
                    role="alert"
                    className="rounded-xl border border-red-600/20 bg-red-600/10 px-4 py-3 text-sm text-red-700 dark:text-red-400"
                  >
                    {authErr}
                  </div>
                )}

                <Button type="submit" variant="accent" size="lg" className="w-full" disabled={authBusy}>
                  {authBusy
                    ? 'Inakagua…'
                    : authStatus?.configured
                      ? 'Ingia'
                      : 'Hifadhi & Ingia'}
                </Button>
              </form>
            )}
          </GlassCard>
        </main>
      </div>
    );
  }

  // Independent Admin Console Layout
  return (
    <div className="min-h-screen flex flex-col bg-[var(--canvas)] text-[var(--ink)]">
      <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-4 px-4 sm:px-6 border-b border-[var(--border)] bg-[var(--canvas)]/88 backdrop-blur-xl">
        <div className="flex items-center gap-3 min-w-0">
          <LogoMark size={28} src={meta?.logo_url} />
          <span className="font-[var(--font-display)] font-extrabold text-sm tracking-tight whitespace-nowrap">
            {meta?.bot_name || 'XBOT'} Console
          </span>
          <span className="hidden sm:inline text-xs text-[var(--ink-faint)]">·</span>
          <span className="hidden sm:inline text-xs text-[var(--ink-muted)] truncate">
            {authStatus?.owner_name || 'MICKNELLA'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to="/"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Tovuti
          </Link>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Badilisha mwonekano"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border)] text-[var(--ink-muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <Button variant="ghost" size="sm" onClick={handleLogout}>
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:inline">Toka</span>
          </Button>
        </div>
      </header>

      <div className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Route-backed Tabs + Toolbar */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex items-center gap-1 overflow-x-auto pb-1">
            {TABS.map(item => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-sm'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            {['users', 'sessions', 'payments'].includes(tab) && (
              <div className="relative flex-1 sm:w-64">
                <Search className="h-4 w-4 text-[var(--ink-faint)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Tafuta…"
                  className="xm-input pl-9 py-2 text-sm"
                />
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => loadTabData(tab)} disabled={loadingData}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              Sasisha
            </Button>
          </div>
        </div>

        {/* Overview Tab */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <GlassCard className="xm-glow-card border-t-2 border-t-blue-500/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Jumla ya Watumiaji</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-500/12 text-blue-600 dark:text-blue-400">
                    <Users className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {totalUsers}
                </div>
                <button type="button" onClick={() => setTab('users')} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer">
                  Simamia watumiaji <ArrowRight className="h-3 w-3" />
                </button>
              </GlassCard>

              <GlassCard className="xm-glow-card border-t-2 border-t-cyan-500/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Bot Zilizopo Hewani</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/12 text-cyan-600 dark:text-cyan-400">
                    <Bot className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {activeBots}
                </div>
                <button type="button" onClick={() => setTab('sessions')} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-cyan-600 dark:text-cyan-400 cursor-pointer">
                  Sessions zote ({allSessions.length}) <ArrowRight className="h-3 w-3" />
                </button>
              </GlassCard>

              <GlassCard className="xm-glow-card border-t-2 border-t-emerald-500/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Malipo Yaliyofanikiwa</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                    <Wallet className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {formatTzs(totalRevenue)}
                </div>
                <span className="mt-2 block text-xs text-[var(--ink-muted)]">
                  Miamala {paidPaymentsCount} · Vifurushi hai: {activeSubs}
                </span>
              </GlassCard>

              <GlassCard className="xm-glow-card border-t-2 border-t-amber-500/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Inasubiri Malipo</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/12 text-amber-600 dark:text-amber-400">
                    <Clock className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {pendingPaymentsCount}
                </div>
                <button type="button" onClick={() => setTab('payments')} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 cursor-pointer">
                  Hakiki malipo <ArrowRight className="h-3 w-3" />
                </button>
              </GlassCard>

              <GlassCard className="xm-glow-card border-t-2 border-t-violet-500/70">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Rufaa Hai</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/12 text-violet-600 dark:text-violet-400">
                    <TrendingUp className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {activeReferrals}
                </div>
                <button type="button" onClick={() => setTab('referrals')} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-violet-600 dark:text-violet-400 cursor-pointer">
                  Angalia rufaa <ArrowRight className="h-3 w-3" />
                </button>
              </GlassCard>

              <GlassCard className="xm-glow-card border-t-2 border-t-emerald-500/50">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--ink-muted)]">Vifurushi Hai</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                    <Activity className="h-4 w-4" />
                  </span>
                </div>
                <div className="mt-3 text-3xl font-extrabold font-mono tabular-nums text-[var(--ink)]">
                  {activeSubs}
                </div>
                <button type="button" onClick={() => setTab('settings')} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 cursor-pointer">
                  Badili mipangilio <ArrowRight className="h-3 w-3" />
                </button>
              </GlassCard>
            </div>

            <GlassCard className="p-0 overflow-hidden">
              <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
                <h2 className="text-sm font-bold text-[var(--ink)]">Services za Render</h2>
                <span className="text-[11px] text-[var(--ink-muted)]">{(overview?.services || []).filter(svc => svc.alive).length} hai / {(overview?.services || []).length}</span>
              </div>
              <div className="divide-y divide-[var(--border)]">
                {(overview?.services || []).map(svc => (
                  <div key={svc.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-[var(--ink)]">{svc.id}{svc.self ? ' · hii' : ''}</div>
                      <div className="text-[11px] text-[var(--ink-muted)]">Sessions {svc.session_count ?? 0} / {svc.capacity ?? '—'} · heartbeat {svc.last_heartbeat_at ? formatDateTime(svc.last_heartbeat_at) : '—'}</div>
                    </div>
                    <StatusText label={svc.alive ? 'Hai' : 'Imekufa'} tone={svc.alive ? 'ok' : 'err'} />
                  </div>
                ))}
                {(overview?.services || []).length === 0 && (
                  <div className="px-5 py-8 text-center text-xs text-[var(--ink-muted)]">Hakuna service iliyojisajili bado. Weka SERVICE_ID kila Render service.</div>
                )}
              </div>
            </GlassCard>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <GlassCard className="p-0 overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[var(--ink)]">Malipo ya Hivi Karibuni</h2>
                  <button type="button" onClick={() => setTab('payments')} className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 cursor-pointer">
                    Yote →
                  </button>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {payments.slice(0, 5).map(p => {
                    const st = paymentStatusInfo(p.status);
                    return (
                      <div key={p.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-[var(--ink)]">{formatPhone(p.phone)}</div>
                          <div className="text-[11px] text-[var(--ink-muted)] truncate">{p.bundle_id}</div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono text-xs font-bold tabular-nums text-[var(--ink)]">
                            {formatTzs(p.amount_tzs)}
                          </div>
                          <StatusText label={st.label} tone={st.tone} />
                        </div>
                      </div>
                    );
                  })}
                  {payments.length === 0 && (
                    <div className="px-5 py-8 text-center text-xs text-[var(--ink-muted)]">Hakuna malipo bado.</div>
                  )}
                </div>
              </GlassCard>

              <GlassCard className="p-0 overflow-hidden">
                <div className="px-5 py-4 border-b border-[var(--border)] flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[var(--ink)]">Sessions za Hivi Karibuni</h2>
                  <button type="button" onClick={() => setTab('sessions')} className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 cursor-pointer">
                    Zote →
                  </button>
                </div>
                <div className="divide-y divide-[var(--border)]">
                  {sessions.slice(0, 5).map(s => {
                    const st = sessionStatusInfo(s.live_status && s.live_status !== 'offline' ? s.live_status : s.status);
                    return (
                      <div key={s.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <div className="font-mono text-xs text-[var(--ink)]">{s.number ? formatPhone(s.number) : s.id}</div>
                          <div className="text-[11px] text-[var(--ink-muted)]">{formatDateTime(s.created_at)}</div>
                        </div>
                        <StatusText label={st.label} tone={st.tone} />
                      </div>
                    );
                  })}
                  {sessions.length === 0 && (
                    <div className="px-5 py-8 text-center text-xs text-[var(--ink-muted)]">Hakuna sessions bado.</div>
                  )}
                </div>
              </GlassCard>
            </div>
          </div>
        )}

        {/* Users Tab */}
        {tab === 'users' && (
          <div className="space-y-4">
            {grantAccId && (
              <GlassCard>
                <form onSubmit={handleGrantDays} className="flex flex-col sm:flex-row sm:items-end gap-3">
                  <div className="flex-1">
                    <label className="block text-xs text-[var(--ink-muted)] mb-1">
                      Ongeza siku za bure kwa <span className="font-mono text-[var(--ink)]">{grantAccId}</span>
                    </label>
                    <input type="number" min={1} max={3650} value={grantDays} onChange={e => setGrantDays(e.target.value)} className="xm-input font-mono" required />
                  </div>
                  <Button type="submit">Toa siku</Button>
                  <Button variant="ghost" onClick={() => setGrantAccId(null)}>Ghairi</Button>
                </form>
              </GlassCard>
            )}

            <GlassCard className="p-0 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                    <tr>
                      <th className="py-3 px-4 font-medium">Akaunti</th>
                      <th className="py-3 px-4 font-medium">Namba</th>
                      <th className="py-3 px-4 font-medium">Hali</th>
                      <th className="py-3 px-4 font-medium">Mwisho</th>
                      <th className="py-3 px-4 font-medium text-right">Nafasi</th>
                      <th className="py-3 px-4 font-medium text-right">Kitendo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredUsers.map(u => {
                      const st = u.trial_state === 'paid'
                        ? { label: 'Kifurushi', tone: 'ok' as const }
                        : u.trial_state === 'trial'
                          ? { label: 'Majaribio', tone: 'cyan' as const }
                          : u.trial_state === 'not_started'
                            ? { label: 'Haijaanza', tone: 'violet' as const }
                            : { label: 'Imeisha', tone: 'err' as const };
                      return (
                        <tr key={u.id} className="hover:bg-[var(--surface-subtle)]/50">
                          <td className="py-3 px-4 font-mono text-xs">{u.id}</td>
                          <td className="py-3 px-4 font-mono text-xs tabular-nums">{u.paid_number ? formatPhone(u.paid_number) : '—'}</td>
                          <td className="py-3 px-4"><StatusText label={st.label} tone={st.tone} /></td>
                          <td className="py-3 px-4 text-xs font-mono tabular-nums text-[var(--ink-muted)]">
                            {u.paid_until || u.trial_ends_at ? formatDateShort(u.paid_until || u.trial_ends_at) : '—'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums">{u.allowed_numbers}</td>
                          <td className="py-3 px-4 text-right">
                            <Button variant="secondary" size="sm" onClick={() => setGrantAccId(u.id)}>+ Siku</Button>
                          </td>
                        </tr>
                      );
                    })}
                    {filteredUsers.length === 0 && (
                      <tr><td colSpan={6} className="py-8 text-center text-[var(--ink-muted)]">Hakuna watumiaji waliopatikana.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </GlassCard>
          </div>
        )}

        {/* Sessions Tab */}
        {tab === 'sessions' && (
          <GlassCard className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Session</th>
                    <th className="py-3 px-4 font-medium">Namba</th>
                    <th className="py-3 px-4 font-medium">Akaunti</th>
                    <th className="py-3 px-4 font-medium">Hali</th>
                    <th className="py-3 px-4 font-medium">Ilianzishwa</th>
                    <th className="py-3 px-4 font-medium text-right">Futa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredSessions.map(s => {
                    const st = sessionStatusInfo(s.live_status && s.live_status !== 'offline' ? s.live_status : s.status);
                    return (
                      <tr key={s.id} className="hover:bg-[var(--surface-subtle)]/50">
                        <td className="py-3 px-4 font-mono text-xs">{s.id}</td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums">{s.number ? formatPhone(s.number) : '—'}</td>
                        <td className="py-3 px-4 font-mono text-xs text-[var(--ink-muted)]">{s.account_id}</td>
                        <td className="py-3 px-4"><StatusText label={st.label} tone={st.tone} /></td>
                        <td className="py-3 px-4 text-xs text-[var(--ink-muted)]">{formatDateTime(s.created_at)}</td>
                        <td className="py-3 px-4 text-right">
                          <Button variant="ghost" size="sm" onClick={() => handleDeleteSession(s.id)}>
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredSessions.length === 0 && (
                    <tr><td colSpan={6} className="py-8 text-center text-[var(--ink-muted)]">Hakuna sessions bado.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        )}

        {/* Payments Tab */}
        {tab === 'payments' && (
          <GlassCard className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">ID</th>
                    <th className="py-3 px-4 font-medium">Namba</th>
                    <th className="py-3 px-4 font-medium">Kifurushi</th>
                    <th className="py-3 px-4 font-medium text-right">Kiasi</th>
                    <th className="py-3 px-4 font-medium">Hali</th>
                    <th className="py-3 px-4 font-medium text-right">Uhakiki</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {filteredPayments.map(p => {
                    const st = paymentStatusInfo(p.status);
                    return (
                      <tr key={p.id} className="hover:bg-[var(--surface-subtle)]/50">
                        <td className="py-3 px-4 font-mono text-xs">{p.id}</td>
                        <td className="py-3 px-4 font-mono text-xs tabular-nums">{formatPhone(p.phone)}</td>
                        <td className="py-3 px-4 text-xs">{p.bundle_id}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">{formatTzs(p.amount_tzs)}</td>
                        <td className="py-3 px-4"><StatusText label={st.label} tone={st.tone} /></td>
                        <td className="py-3 px-4 text-right">
                          {p.status !== 'paid' ? (
                            <Button variant="secondary" size="sm" onClick={() => handleVerifyPayment(p.id)}>Hakiki</Button>
                          ) : (
                            <span className="text-xs text-[var(--ink-faint)]">Imekamilika</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredPayments.length === 0 && (
                    <tr><td colSpan={6} className="py-8 text-center text-[var(--ink-muted)]">Hakuna rekodi za malipo bado.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        )}

        {/* Bundles Tab */}
        {tab === 'bundles' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <GlassCard className="lg:col-span-5 space-y-4">
              <h2 className="text-base font-bold">{bfId ? 'Hariri kifurushi' : 'Unda kifurushi kipya'}</h2>
              <form onSubmit={handleSaveBundle} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Jina</label>
                  <input value={bfLabel} onChange={e => setBfLabel(e.target.value)} className="xm-input" placeholder="Mfano: Wiki 1" required />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Siku</label>
                    <input type="number" min={1} value={bfDays} onChange={e => setBfDays(e.target.value)} className="xm-input font-mono" required />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Bei (TZS)</label>
                    <input type="number" min={0} value={bfPrice} onChange={e => setBfPrice(e.target.value)} className="xm-input font-mono" required />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Namba +</label>
                    <input type="number" min={0} value={bfExtra} onChange={e => setBfExtra(e.target.value)} className="xm-input font-mono" required />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Maelezo</label>
                  <input value={bfDesc} onChange={e => setBfDesc(e.target.value)} className="xm-input" placeholder="Faida kuu ya kifurushi" />
                </div>
                <div className="space-y-2 pt-1">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={bfActive} onChange={e => setBfActive(e.target.checked)} className="h-4 w-4 accent-[var(--ink)]" />
                    Inapatikana kwa wateja
                  </label>
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input type="checkbox" checked={bfFeatured} onChange={e => setBfFeatured(e.target.checked)} className="h-4 w-4 accent-violet-600" />
                    Weka kama chaguo bora (Featured)
                  </label>
                </div>
                <div className="flex items-center gap-2 pt-2">
                  <Button type="submit" variant="accent" className="flex-1">Hifadhi</Button>
                  {bfId && <Button variant="ghost" onClick={resetBundleForm}>Ghairi</Button>}
                </div>
              </form>
            </GlassCard>

            <div className="lg:col-span-7 space-y-3">
              {bundles.map(b => (
                <GlassCard key={b.id} className={`flex items-center justify-between gap-4 py-4 ${b.featured ? 'border-violet-500/45' : ''}`}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm">{b.label || b.name}</strong>
                      {b.featured && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-600 dark:text-violet-400">
                          <Star className="h-3 w-3 fill-current" /> Chaguo bora
                        </span>
                      )}
                      <StatusText label={b.active === false ? 'Imezimwa' : 'Hai'} tone={b.active === false ? 'muted' : 'ok'} />
                    </div>
                    <div className="text-xs font-mono text-[var(--ink-muted)] mt-1 tabular-nums">
                      {formatTzs(b.price_tzs ?? b.price)} · Siku {b.days} · +{b.extra_numbers ?? 0} namba
                    </div>
                    {b.description && <p className="text-xs text-[var(--ink-faint)] mt-1 truncate">{b.description}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setBfId(b.id);
                        setBfLabel(b.label || b.name || '');
                        setBfDays(String(b.days));
                        setBfPrice(String(b.price_tzs ?? b.price ?? 0));
                        setBfExtra(String(b.extra_numbers ?? 0));
                        setBfDesc(b.description || '');
                        setBfActive(b.active !== false);
                        setBfFeatured(Boolean(b.featured));
                      }}
                    >
                      Hariri
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => handleDeleteBundle(b.id)}>
                      <Trash2 className="h-3.5 w-3.5 text-red-600" />
                    </Button>
                  </div>
                </GlassCard>
              ))}
            </div>
          </div>
        )}

        {/* Referrals Tab */}
        {tab === 'referrals' && (
          <GlassCard className="p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[var(--border)] text-xs text-[var(--ink-muted)]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Aliyealika</th>
                    <th className="py-3 px-4 font-medium">Aliyealikwa</th>
                    <th className="py-3 px-4 font-medium">Hali</th>
                    <th className="py-3 px-4 font-medium text-right">Tarehe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {referrals.map(r => (
                    <tr key={String(r.id)} className="hover:bg-[var(--surface-subtle)]/50">
                      <td className="py-3 px-4 font-mono text-xs">{r.referrer_code}</td>
                      <td className="py-3 px-4 font-mono text-xs text-[var(--ink-muted)]">{r.referee_id}</td>
                      <td className="py-3 px-4">
                        <StatusText label={r.rewarded ? `Imezawadiwa (+${r.reward_days}s)` : 'Inasubiri'} tone={r.rewarded ? 'ok' : 'warn'} />
                      </td>
                      <td className="py-3 px-4 text-right text-xs text-[var(--ink-muted)]">{formatDateShort(r.created_at)}</td>
                    </tr>
                  ))}
                  {referrals.length === 0 && (
                    <tr><td colSpan={4} className="py-8 text-center text-[var(--ink-muted)]">Hakuna rekodi za rufaa bado.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>
        )}

        {/* Channels Tab */}
        {tab === 'channels' && (
          <div className="space-y-4">
            <GlassCard className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">Ongeza WhatsApp Channel</h2>
                  <p className="text-xs text-[var(--ink-muted)]">
                    Sessions zilizounganishwa zitafollow na kureact pale inapoungwa mkono na WhatsApp.
                  </p>
                </div>
                <Button variant="primary" size="sm" onClick={handleFollowAll} disabled={followBusy}>
                  {followBusy ? 'Inatuma…' : 'Follow kwa sessions zote'}
                </Button>
              </div>
              <form onSubmit={handleAddChannel} className="flex flex-col sm:flex-row gap-3">
                <input value={channelInvite} onChange={e => setChannelInvite(e.target.value)} placeholder="https://whatsapp.com/channel/..." className="xm-input flex-1" required />
                <input value={channelName} onChange={e => setChannelName(e.target.value)} placeholder="Jina (hiari)" className="xm-input sm:w-48" />
                <Button type="submit"><Plus className="h-4 w-4" />Ongeza</Button>
              </form>
            </GlassCard>

            <div className="space-y-2">
              {mainChannel && (
                <GlassCard className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{mainChannel.name || 'Channel kuu'} · Kuu</div>
                    <div className="text-xs font-mono text-[var(--ink-muted)] truncate">{mainChannel.invite || mainChannel.jid}</div>
                  </div>
                  <StatusText label="Auto-follow" tone="ok" />
                </GlassCard>
              )}
              {channels.map((c, idx) => (
                <GlassCard key={`${c.invite}-${idx}`} className="flex items-center justify-between gap-4 py-4">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{c.name || 'WhatsApp Channel'}</div>
                    <div className="text-xs font-mono text-[var(--ink-muted)] truncate">{c.invite || c.jid}</div>
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => handleDeleteChannel(idx)}>
                    <Trash2 className="h-3.5 w-3.5 text-red-600" />
                  </Button>
                </GlassCard>
              ))}
            </div>
          </div>
        )}

        {/* Complete Live Settings Tab */}
        {tab === 'xmirror' && adminToken && <XmirrorAdmin adminToken={adminToken} toast={toast} />}

        {tab === 'settings' && (
          <form onSubmit={handleSaveSettings} className="space-y-6">
            {/* Trial Management */}
            <GlassCard className="space-y-4 border-t-2 border-t-cyan-500/70">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--ink)]">Usimamizi wa Majaribio (Trial)</h2>
                  <p className="text-xs text-[var(--ink-muted)]">Weka muda, sheria za kuanza, na tabia muda unapoisha.</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.trial_enabled !== false}
                    onChange={e => setSettings(prev => ({ ...prev, trial_enabled: e.target.checked }))}
                    className="h-4 w-4 accent-cyan-600"
                  />
                  Washa Majaribio
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Siku za Majaribio</label>
                  <input
                    type="number" min={0}
                    value={String(settings.trial_days ?? 3)}
                    onChange={e => setSettings(prev => ({ ...prev, trial_days: Number(e.target.value) }))}
                    className="xm-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Nafasi za Namba (Awali)</label>
                  <input
                    type="number" min={1}
                    value={String(settings.free_numbers ?? 1)}
                    onChange={e => setSettings(prev => ({ ...prev, free_numbers: Number(e.target.value) }))}
                    className="xm-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Sheria ya Kuanza Trial</label>
                  <select
                    value={String(settings.trial_activation_mode || 'first_connect')}
                    onChange={e => setSettings(prev => ({ ...prev, trial_activation_mode: e.target.value }))}
                    className="xm-input"
                  >
                    <option value="first_connect">Bot ya kwanza ikijiunga</option>
                    <option value="manual">Admin akiwasha tu</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Muda Unapoisha</label>
                  <select
                    value={String(settings.trial_expiry_behavior || 'pause')}
                    onChange={e => setSettings(prev => ({ ...prev, trial_expiry_behavior: e.target.value }))}
                    className="xm-input"
                  >
                    <option value="pause">Simamisha huduma</option>
                    <option value="disconnect">Tenganisha bot</option>
                  </select>
                </div>
              </div>
            </GlassCard>

            {/* Referral Management */}
            <GlassCard className="space-y-4 border-t-2 border-t-violet-500/70">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-[var(--ink)]">Usimamizi wa Rufaa</h2>
                  <p className="text-xs text-[var(--ink-muted)]">Badili siku za zawadi, kikomo, na maelezo ya kampeni.</p>
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.referral_enabled !== false}
                    onChange={e => setSettings(prev => ({ ...prev, referral_enabled: e.target.checked }))}
                    className="h-4 w-4 accent-violet-600"
                  />
                  Kampeni Hai
                </label>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Siku za Zawadi</label>
                  <input
                    type="number" min={0}
                    value={String(settings.referral_reward_days ?? 7)}
                    onChange={e => setSettings(prev => ({ ...prev, referral_reward_days: Number(e.target.value) }))}
                    className="xm-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Kikomo cha Zawadi (0 = bila kikomo)</label>
                  <input
                    type="number" min={0}
                    value={String(settings.referral_max_rewards ?? 0)}
                    onChange={e => setSettings(prev => ({ ...prev, referral_max_rewards: Number(e.target.value) }))}
                    className="xm-input font-mono"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={settings.referral_require_paid !== false}
                      onChange={e => setSettings(prev => ({ ...prev, referral_require_paid: e.target.checked }))}
                      className="h-4 w-4 accent-violet-600"
                    />
                    Sharti rafiki alipie kwanza
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Ujumbe wa Kampeni (hiari)</label>
                <input
                  value={String(settings.referral_note || '')}
                  onChange={e => setSettings(prev => ({ ...prev, referral_note: e.target.value }))}
                  placeholder="Mfano: Alika marafiki zako upate wiki ya bure!"
                  className="xm-input"
                />
              </div>
            </GlassCard>

            {/* Platform Branding & Feature Flags */}
            <GlassCard className="space-y-5 border-t-2 border-t-blue-500/70">
              <div>
                <h2 className="text-base font-bold text-[var(--ink)]">Utambulisho wa Jukwaa & Vipengele</h2>
                <p className="text-xs text-[var(--ink-muted)]">Jina la tovuti, nembo, rangi kuu, na hali ya matengenezo.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Jina la Jukwaa</label>
                  <input value={String(settings.bot_name || 'XBOT')} onChange={e => setSettings(prev => ({ ...prev, bot_name: e.target.value }))} className="xm-input" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Mmiliki</label>
                  <input value={String(settings.owner_name || '')} onChange={e => setSettings(prev => ({ ...prev, owner_name: e.target.value }))} className="xm-input" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Kikoa cha Tovuti</label>
                  <input value={String(settings.site_domain || '')} onChange={e => setSettings(prev => ({ ...prev, site_domain: e.target.value }))} className="xm-input font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">URL ya Nembo (hiari)</label>
                  <input value={String(settings.logo_url || '')} onChange={e => setSettings(prev => ({ ...prev, logo_url: e.target.value }))} placeholder="https://..." className="xm-input font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Rangi ya Lafudhi (Theme)</label>
                  <select value={String(settings.theme_accent || 'cyan')} onChange={e => setSettings(prev => ({ ...prev, theme_accent: e.target.value }))} className="xm-input">
                    <option value="cyan">Cyan</option>
                    <option value="violet">Violet</option>
                    <option value="blue">Electric Blue</option>
                    <option value="emerald">Emerald</option>
                    <option value="amber">Amber</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Toleo</label>
                  <input value={String(settings.version || '1.0.0')} onChange={e => setSettings(prev => ({ ...prev, version: e.target.value }))} className="xm-input font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                {FEATURE_TOGGLES.map(ft => {
                  const checked = ft.key === 'maintenance_mode' ? Boolean(settings[ft.key]) : settings[ft.key] !== false;
                  return (
                    <label key={ft.key} className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)]/55 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => setSettings(prev => ({ ...prev, [ft.key]: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 accent-cyan-600"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-[var(--ink)]">{ft.label}</span>
                        <span className="block text-[11px] text-[var(--ink-faint)]">{ft.hint}</span>
                      </span>
                    </label>
                  );
                })}
              </div>

              {Boolean(settings.maintenance_mode) && (
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Ujumbe wa Matengenezo</label>
                  <input
                    value={String(settings.maintenance_message || '')}
                    onChange={e => setSettings(prev => ({ ...prev, maintenance_message: e.target.value }))}
                    className="xm-input"
                  />
                </div>
              )}
            </GlassCard>

            {/* Bot Configuration */}
            <GlassCard className="space-y-4">
              <div>
                <h2 className="text-base font-bold text-[var(--ink)]">Usimamizi wa Bot</h2>
                <p className="text-xs text-[var(--ink-muted)]">Alama ya amri, mipaka, auto-react na amri zilizozimwa.</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Prefix ya Amri</label>
                  <input value={String(settings.prefix || '.')} onChange={e => setSettings(prev => ({ ...prev, prefix: e.target.value }))} className="xm-input font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Kikomo cha Upakuaji (MB)</label>
                  <input type="number" min={1} value={String(settings.max_download_mb ?? 50)} onChange={e => setSettings(prev => ({ ...prev, max_download_mb: Number(e.target.value) }))} className="xm-input font-mono" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">Emoji ya Auto-React</label>
                  <input
                    value={String(autoReact.emoji || '❤️')}
                    onChange={e => setSettings(prev => ({ ...prev, auto_react: { ...autoReact, emoji: e.target.value } }))}
                    className="xm-input"
                  />
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoReact.enabled !== false}
                      onChange={e => setSettings(prev => ({ ...prev, auto_react: { ...autoReact, enabled: e.target.checked } }))}
                      className="h-4 w-4 accent-cyan-600"
                    />
                    Washa Auto-React
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--ink-muted)] mb-1">
                  Amri zilizozimwa (tenganisha kwa mkato, mfano: sticker, ai)
                </label>
                <input
                  value={disabledCmdStr}
                  onChange={e =>
                    setSettings(prev => ({
                      ...prev,
                      disabled_commands: e.target.value.split(',').map(s => s.trim()).filter(Boolean),
                    }))
                  }
                  className="xm-input font-mono"
                  placeholder="mfano: ytmp3, tiktok"
                />
              </div>

              <div className="pt-3 border-t border-[var(--border)] flex justify-end">
                <Button type="submit" variant="accent" size="lg" disabled={savingSettings}>
                  {savingSettings ? 'Inahifadhi…' : 'Hifadhi mipangilio yote'}
                </Button>
              </div>
            </GlassCard>
          </form>
        )}
      </div>
    </div>
  );
}
