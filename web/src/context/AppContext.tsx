import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type {
  Account,
  BotEventItem,
  BotSession,
  Bundle,
  NotificationItem,
  NotificationPreferences,
  PaymentRecord,
  PlatformMeta,
  ReferralSummary,
} from '../types';
import { apiRequest, buildDeviceFingerprint } from '../lib/api';

interface ToastState {
  id: number;
  message: string;
  tone: 'default' | 'error';
}

interface AppContextValue {
  account: Account | null;
  recoveryCode: string | null;
  accountLoading: boolean;
  sessions: BotSession[];
  bundles: Bundle[];
  payments: PaymentRecord[];
  referral: ReferralSummary | null;
  notifications: NotificationItem[];
  unreadCount: number;
  events: BotEventItem[];
  preferences: NotificationPreferences;
  meta: PlatformMeta | null;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  toast: (message: string, tone?: 'default' | 'error') => void;
  refreshMe: (overrideAccountId?: string) => Promise<void>;
  refreshMeta: () => Promise<void>;
  refreshBundles: () => Promise<void>;
  refreshPayments: (overrideAccountId?: string) => Promise<void>;
  refreshReferral: (overrideAccountId?: string) => Promise<void>;
  refreshNotifications: (overrideAccountId?: string) => Promise<void>;
  refreshEvents: (overrideAccountId?: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
  savePreferences: (patch: Partial<NotificationPreferences>) => Promise<void>;
  setRecoveredAccount: (account: Account, usedCode?: string) => Promise<void>;
  adminToken: string | null;
  setAdminToken: (token: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const STORAGE_ACCOUNT_ID = 'xbot_account_id';
const STORAGE_RECOVERY = 'xbot_recovery_code';
const STORAGE_THEME = 'xbot_theme';

const DEFAULT_PREFS: NotificationPreferences = {
  bot_events: true,
  payment_alerts: true,
  expiry_reminders: true,
  referral_alerts: true,
};

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [recoveryCode, setRecoveryCode] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_RECOVERY);
    } catch {
      return null;
    }
  });
  const [accountLoading, setAccountLoading] = useState(true);
  const [sessions, setSessions] = useState<BotSession[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [referral, setReferral] = useState<ReferralSummary | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [events, setEvents] = useState<BotEventItem[]>([]);
  const [preferences, setPreferences] = useState<NotificationPreferences>(DEFAULT_PREFS);
  const [meta, setMeta] = useState<PlatformMeta | null>(null);
  const [toastState, setToastState] = useState<ToastState | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return document.documentElement.classList.contains('dark') ? 'dark' : 'light';
  });

  const toast = useCallback((message: string, tone: 'default' | 'error' = 'default') => {
    const id = Date.now();
    setToastState({ id, message, tone });
    window.setTimeout(() => {
      setToastState(prev => (prev && prev.id === id ? null : prev));
    }, 3600);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme(prev => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.classList.toggle('dark', next === 'dark');
      document.documentElement.style.colorScheme = next;
      try {
        localStorage.setItem(STORAGE_THEME, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const refreshBundles = useCallback(async () => {
    try {
      const data = await apiRequest<{ bundles: Bundle[] }>('/api/bundles');
      setBundles(Array.isArray(data.bundles) ? data.bundles : []);
    } catch {
      // handled in UI
    }
  }, []);

  const refreshMeta = useCallback(async () => {
    try {
      const data = await apiRequest<PlatformMeta>('/api/meta');
      setMeta(data);
    } catch {
      // non-fatal
    }
  }, []);

  const refreshMe = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<{
        account: Account;
        sessions: BotSession[];
        referral: ReferralSummary;
        unread_notifications?: number;
      }>(`/api/me?account_id=${encodeURIComponent(id)}`);
      setAccount(data.account);
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
      if (data.referral) setReferral(prev => ({ ...prev, ...data.referral }));
      if (typeof data.unread_notifications === 'number') setUnreadCount(data.unread_notifications);
    } catch {
      // keep existing state
    }
  }, [account?.id]);

  const refreshPayments = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<{ payments: PaymentRecord[] }>(
        `/api/payments?account_id=${encodeURIComponent(id)}`,
      );
      setPayments(Array.isArray(data.payments) ? data.payments : []);
    } catch {
      // non-fatal
    }
  }, [account?.id]);

  const refreshReferral = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<ReferralSummary>(
        `/api/referral?account_id=${encodeURIComponent(id)}`,
      );
      setReferral(data);
    } catch {
      // non-fatal
    }
  }, [account?.id]);

  const refreshNotifications = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<{ notifications: NotificationItem[]; unread: number }>(
        `/api/notifications?account_id=${encodeURIComponent(id)}`,
      );
      setNotifications(Array.isArray(data.notifications) ? data.notifications : []);
      setUnreadCount(Number(data.unread || 0));
    } catch {
      // non-fatal
    }
  }, [account?.id]);

  const refreshEvents = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<{ events: BotEventItem[] }>(
        `/api/activity?account_id=${encodeURIComponent(id)}`,
      );
      setEvents(Array.isArray(data.events) ? data.events : []);
    } catch {
      // non-fatal
    }
  }, [account?.id]);

  const refreshPreferences = useCallback(async (overrideAccountId?: string) => {
    const id = overrideAccountId || account?.id;
    if (!id) return;
    try {
      const data = await apiRequest<{ preferences: NotificationPreferences }>(
        `/api/preferences?account_id=${encodeURIComponent(id)}`,
      );
      if (data.preferences) setPreferences(data.preferences);
    } catch {
      // non-fatal
    }
  }, [account?.id]);

  const markAllNotificationsRead = useCallback(async () => {
    if (!account?.id) return;
    try {
      const data = await apiRequest<{ notifications: NotificationItem[]; unread: number }>(
        '/api/notifications/read',
        { method: 'POST', body: { account_id: account.id, all: true } },
      );
      setNotifications(data.notifications || []);
      setUnreadCount(0);
    } catch {
      // ignore
    }
  }, [account?.id]);

  const markNotificationRead = useCallback(async (notifId: string) => {
    if (!account?.id) return;
    try {
      const data = await apiRequest<{ notifications: NotificationItem[]; unread: number }>(
        '/api/notifications/read',
        { method: 'POST', body: { account_id: account.id, id: notifId } },
      );
      setNotifications(data.notifications || []);
      setUnreadCount(Number(data.unread || 0));
    } catch {
      // ignore
    }
  }, [account?.id]);

  const savePreferences = useCallback(async (patch: Partial<NotificationPreferences>) => {
    if (!account?.id) return;
    const optimistic = { ...preferences, ...patch };
    setPreferences(optimistic);
    try {
      const data = await apiRequest<{ preferences: NotificationPreferences }>(
        '/api/preferences',
        { method: 'POST', body: { account_id: account.id, preferences: optimistic } },
      );
      setPreferences(data.preferences);
      toast('Mapendeleo ya arifa yamehifadhiwa.');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Imeshindikana kuhifadhi.', 'error');
    }
  }, [account?.id, preferences, toast]);

  const setRecoveredAccount = useCallback(async (nextAccount: Account, usedCode?: string) => {
    setAccount(nextAccount);
    try {
      localStorage.setItem(STORAGE_ACCOUNT_ID, nextAccount.id);
      if (usedCode) {
        localStorage.setItem(STORAGE_RECOVERY, usedCode);
        setRecoveryCode(usedCode);
      }
    } catch {
      // ignore
    }
    await Promise.all([
      refreshMe(nextAccount.id),
      refreshPayments(nextAccount.id),
      refreshReferral(nextAccount.id),
      refreshNotifications(nextAccount.id),
      refreshEvents(nextAccount.id),
      refreshPreferences(nextAccount.id),
    ]);
  }, [refreshEvents, refreshMe, refreshNotifications, refreshPayments, refreshPreferences, refreshReferral]);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      setAccountLoading(true);
      await Promise.all([refreshMeta(), refreshBundles()]);
      try {
        const refParam = new URLSearchParams(window.location.search).get('ref') || '';
        const savedId = (() => {
          try {
            return localStorage.getItem(STORAGE_ACCOUNT_ID) || '';
          } catch {
            return '';
          }
        })();
        const fp = await buildDeviceFingerprint();
        const data = await apiRequest<{
          account: Account;
          recovery_code: string | null;
        }>('/api/account/auto', {
          method: 'POST',
          body: {
            fingerprint: fp,
            ...(savedId ? { accountId: savedId } : {}),
            ...(refParam ? { referralCode: refParam, ref: refParam } : {}),
          },
        });
        if (!active) return;
        setAccount(data.account);
        try {
          localStorage.setItem(STORAGE_ACCOUNT_ID, data.account.id);
        } catch {
          // ignore
        }
        if (data.recovery_code) {
          setRecoveryCode(data.recovery_code);
          try {
            localStorage.setItem(STORAGE_RECOVERY, data.recovery_code);
          } catch {
            // ignore
          }
        }
        await Promise.all([
          refreshMe(data.account.id),
          refreshPayments(data.account.id),
          refreshReferral(data.account.id),
          refreshNotifications(data.account.id),
          refreshEvents(data.account.id),
          refreshPreferences(data.account.id),
        ]);
      } catch {
        // fail silently on background provision; user actions will surface errors
      } finally {
        if (active) setAccountLoading(false);
      }
    }
    bootstrap();
    return () => {
      active = false;
    };
  }, [refreshBundles, refreshEvents, refreshMe, refreshMeta, refreshNotifications, refreshPayments, refreshPreferences, refreshReferral]);

  return (
    <AppContext.Provider
      value={{
        account,
        recoveryCode,
        accountLoading,
        sessions,
        bundles,
        payments,
        referral,
        notifications,
        unreadCount,
        events,
        preferences,
        meta,
        theme,
        toggleTheme,
        toast,
        refreshMe,
        refreshMeta,
        refreshBundles,
        refreshPayments,
        refreshReferral,
        refreshNotifications,
        refreshEvents,
        markAllNotificationsRead,
        markNotificationRead,
        savePreferences,
        setRecoveredAccount,
        adminToken,
        setAdminToken,
      }}
    >
      {children}
      {toastState && (
        <div
          role="status"
          aria-live="polite"
          className={`no-print fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-5 py-2.5 text-sm font-medium shadow-xl backdrop-blur-xl transition-all ${
            toastState.tone === 'error'
              ? 'bg-red-600 text-white'
              : 'bg-[var(--invert-bg)] text-[var(--invert-ink)] border border-[var(--border-strong)]'
          }`}
        >
          {toastState.message}
        </div>
      )}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp lazima itumike ndani ya AppProvider');
  return ctx;
}
