import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Lock, LogOut, MessageSquare, Phone, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { apiRequest } from '../lib/api';
import { deriveMirrorKey, decryptMirrorPayload } from '../lib/mirrorCrypto';
import { MirrorHeader, MirrorLogin, MirrorOff } from '../components/mirror/MirrorLogin';
import { ChatList } from '../components/mirror/ChatList';
import { ChatPane } from '../components/mirror/ChatPane';
import { ProfileModal } from '../components/mirror/ProfileModal';
import { GroupList, CallList } from '../components/mirror/GroupCallLists';
import { UnlockModal } from '../components/mirror/UnlockModal';
import { InstallButton, InstallPopup } from '../components/mirror/InstallButton';
import { maskPhoneNumber } from '../components/mirror/phone';
import type {
  MirrorCall, MirrorChat, MirrorEvent, MirrorFeature, MirrorRow, MirrorUnlocks, SendMedia,
} from '../components/mirror/types';

// Xmirror page — standalone like Admin (no Layout/sidebar clash), same
// tokens/fonts/glass. One login is kept on this device forever (token +
// password in localStorage) until sign out; refresh never asks again.
// Paid unlocks (viewing 7 days; sending forever): locked secrets never arrive;
// clicking a locked item opens its pack to pay.
const packForFeature = (unlocks: MirrorUnlocks | null, feature: MirrorFeature) => {
  const hits = (unlocks?.packs || []).filter(p => p.features.includes(feature));
  return hits.sort((a, b) => a.price_tzs - b.price_tzs)[0]?.id || 'everything';
};

export function MirrorPage() {
  const { number = '' } = useParams();
  const { theme, toggleTheme } = useApp();
  const [token, setToken] = useState<string | null>(null);
  const [events, setEvents] = useState<MirrorEvent[]>([]);
  const [unlocks, setUnlocks] = useState<MirrorUnlocks | null>(null);
  const [tab, setTab] = useState<'chats' | 'groups' | 'calls'>('chats');
  const [activeJid, setActiveJid] = useState<string | null>(null);
  const [profileJid, setProfileJid] = useState<string | null>(null);
  const [unlockPackId, setUnlockPackId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [mirrorOff, setMirrorOff] = useState(false);
  const keyRef = useRef<CryptoKey | null>(null);
  const seenRows = useRef(new Set<string>());

  const storeKey = `xmirror_session_${number}`;

  // OFF screen: while Xmirror is off there is no login at all. Poll the
  // public status so the page opens itself again when turned ON.
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const st = await apiRequest<{ exists: boolean; enabled: boolean }>(
          `/api/wa-mirror/${number}/status`);
        if (alive) setMirrorOff(Boolean(st.exists && !st.enabled));
      } catch { /* keep current screen on network hiccup */ }
    };
    check();
    const t = window.setInterval(check, 5000);
    return () => { alive = false; window.clearInterval(t); };
  }, [number]);
  const login = useCallback(async (password: string) => {
    const data = await apiRequest<{ token: string; salt: string; unlocks: MirrorUnlocks }>(
      `/api/wa-mirror/${number}/login`, { method: 'POST', body: { password } });
    keyRef.current = await deriveMirrorKey(password, data.salt);
    seenRows.current = new Set();
    setEvents([]);
    setUnlocks(data.unlocks || null);
    setToken(data.token);
    try {
      localStorage.setItem(storeKey, JSON.stringify(
        { token: data.token, salt: data.salt, password }));
    } catch { /* storage full/blocked: session still works this visit */ }
  }, [number, storeKey]);

  // Restore the kept login on refresh — no password again.
  useEffect(() => {
    let saved: { token?: string; salt?: string; password?: string } | null = null;
    try { saved = JSON.parse(localStorage.getItem(storeKey) || 'null'); } catch { saved = null; }
    if (!saved?.token || !saved.salt || !saved.password) return;
    let alive = true;
    deriveMirrorKey(saved.password, saved.salt).then(key => {
      if (!alive) return;
      keyRef.current = key;
      setToken(saved!.token!);
    }).catch(() => {});
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [number]);

  const logout = useCallback(() => {
    try { localStorage.removeItem(storeKey); } catch { /* ignore */ }
    setToken(prev => {
      if (prev) {
        apiRequest(`/api/wa-mirror/${number}/logout`,
          { method: 'POST', adminToken: prev }).catch(() => {});
      }
      return null;
    });
    keyRef.current = null;
    seenRows.current = new Set();
    setEvents([]);
    setUnlocks(null);
    setActiveJid(null);
    setProfileJid(null);
    setUnlockPackId(null);
  }, [number, storeKey]);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    const poll = async () => {
      try {
        const data = await apiRequest<{ rows: MirrorRow[]; unlocks: MirrorUnlocks }>(
          `/api/wa-mirror/${number}/data`, { adminToken: token });
        if (!alive || !keyRef.current) return;
        if (data.unlocks) setUnlocks(data.unlocks);
        const fresh: MirrorEvent[] = [];
        for (const row of data.rows || []) {
          if (seenRows.current.has(row.id)) continue;
          seenRows.current.add(row.id);
          const ev = await decryptMirrorPayload<MirrorEvent>(keyRef.current, row.payload);
          if (ev) fresh.push(ev);
        }
        if (fresh.length && alive) setEvents(prev => [...prev, ...fresh]);
      } catch (err) {
        const e = err as { status?: number; payload?: { off?: boolean } };
        if (e?.payload?.off && alive) setMirrorOff(true);
        else if (e?.status === 401 && alive) logout();
      }
    };
    poll();
    const t = window.setInterval(poll, 3000);
    const tick = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; window.clearInterval(t); window.clearInterval(tick); };
  }, [token, number, logout]);

  const featureUnlocked = useCallback((f: MirrorFeature) =>
    Boolean(unlocks?.features?.[f]?.unlocked), [unlocks]);
  const sendMessage = useCallback(async (chat: MirrorChat, text: string, media?: SendMedia) => {
    if (!token) throw new Error('Ingia tena.');
    await apiRequest(`/api/wa-mirror/${number}/send`, {
      method: 'POST', adminToken: token,
      body: { chat_key: chat.info.jid, text, ...(media ? { media } : {}) },
    });
  }, [number, token]);
  const openLocked = useCallback((f: MirrorFeature) =>
    setUnlockPackId(packForFeature(unlocks, f)), [unlocks]);

  const { chats, groups, calls, lockedCallCount, numbersByKey } = useMemo(() => {
    const numbers = new Map<string, string>();
    const mediaByMsg = new Map<string, MirrorEvent & { media: unknown }>();
    for (const ev of events) {
      if (ev.kind === 'secret' && ev.feature === 'numbers') numbers.set(ev.key, ev.number);
      if (ev.kind === 'secret' && 'messageId' in ev && ev.messageId) {
        mediaByMsg.set(ev.messageId, ev as MirrorEvent & { media: unknown });
      }
    }
    const map = new Map<string, MirrorChat>();
    const ensure = (jid: string, info?: MirrorChat['info']) => {
      let chat = map.get(jid);
      if (!chat) {
        chat = {
          info: info || { jid, number: '', name: null, pic: null },
          messages: [], lastAt: 0, typing: false,
        };
        map.set(jid, chat);
      } else if (info) {
        chat.info = {
          ...chat.info,
          name: info.name || chat.info.name,
          pic: info.pic || chat.info.pic,
          number: info.number || chat.info.number,
          isGroup: info.isGroup ?? chat.info.isGroup,
          participants: info.participants ?? chat.info.participants,
        };
      }
      return chat;
    };
    const pushMessage = (chat: MirrorChat, message: MirrorChat['messages'][number]) => {
      if (chat.messages.some(m => m.id === message.id)) return;
      const secret = mediaByMsg.get(message.id) as { media?: MirrorChat['messages'][number]['media'] } | undefined;
      chat.messages.push({ ...message, media: secret?.media || message.media || null, reactions: [], deleted: false });
      chat.messages.sort((a, b) => a.at - b.at);
      chat.lastAt = Math.max(chat.lastAt, message.at);
    };
    const callList: MirrorCall[] = [];
    let lockedCalls = 0;
    for (const ev of events) {
      if (ev.kind === 'message') {
        pushMessage(ensure(ev.chatJid, ev.chat), ev.message as MirrorChat['messages'][number]);
      } else if (ev.kind === 'group-info') {
        const chat = ensure(ev.chatJid, ev.chat);
        chat.lastAt = Math.max(chat.lastAt, ev.at);
      } else if (ev.kind === 'secret' && ev.feature === 'groups') {
        pushMessage(ensure(ev.chatJid, ev.chat), ev.message as MirrorChat['messages'][number]);
      } else if (ev.kind === 'secret' && ev.feature === 'calls') {
        if (!callList.some(c => c.id && c.id === ev.call.id)) callList.push(ev.call);
      } else if (ev.kind === 'call-info') {
        lockedCalls += 1;
      } else if (ev.kind === 'reaction') {
        const chat = ensure(ev.chatJid, ev.chat);
        const msg = chat.messages.find(m => m.id === ev.targetId);
        if (msg) msg.reactions = ev.emoji ? [ev.emoji] : [];
      } else if (ev.kind === 'deleted') {
        const chat = ensure(ev.chatJid, ev.chat);
        const msg = chat.messages.find(m => m.id === ev.targetId);
        if (msg) { msg.deleted = true; msg.text = ''; msg.label = null; msg.media = null; }
      } else if (ev.kind === 'receipt') {
        const msg = map.get(ev.chatJid)?.messages.find(m => m.id === ev.targetId);
        if (msg) msg.status = Math.max(msg.status, ev.status);
      } else if (ev.kind === 'presence') {
        const chat = ensure(ev.chatJid);
        chat.typing = (ev.presence === 'composing' || ev.presence === 'recording')
          && now - ev.at < 10000;
      }
    }
    // Full numbers only exist in secret rows (paid) or old rows; attach
    // by chat key so display can mask/unmask by unlock state.
    for (const chat of map.values()) {
      if (!chat.info.number && numbers.has(chat.info.jid)) {
        chat.info = { ...chat.info, number: numbers.get(chat.info.jid) || '' };
      }
    }
    const all = [...map.values()].sort((a, b) => b.lastAt - a.lastAt);
    return {
      chats: all.filter(c => !c.info.isGroup && (c.messages.length > 0 || c.typing)),
      groups: all.filter(c => c.info.isGroup),
      calls: callList.sort((a, b) => b.at - a.at),
      lockedCallCount: Math.max(0, lockedCalls - callList.length),
      numbersByKey: numbers,
    };
  }, [events, now]);

  if (mirrorOff) {
    return <MirrorOff number={number} theme={theme} onToggleTheme={toggleTheme} />;
  }
  if (!token) {
    return <MirrorLogin number={number} theme={theme} onToggleTheme={toggleTheme} onLogin={login} />;
  }

  const active = [...chats, ...groups].find(c => c.info.jid === activeJid) || null;
  const profileChat = [...chats, ...groups].find(c => c.info.jid === profileJid) || null;
  const numbersUnlocked = featureUnlocked('numbers');
  const tabs = [
    { id: 'chats' as const, label: 'Chats', icon: <MessageSquare className="h-4 w-4" />, locked: false },
    { id: 'groups' as const, label: 'Groups', icon: <Users className="h-4 w-4" />, locked: !featureUnlocked('groups') },
    { id: 'calls' as const, label: 'Simu', icon: <Phone className="h-4 w-4" />, locked: !featureUnlocked('calls') },
  ];

  return (
    <div className="relative flex h-screen flex-col overflow-hidden bg-[var(--canvas)]">
      <div aria-hidden className="pointer-events-none absolute -left-32 -top-32 h-80 w-80 rounded-full bg-cyan-500/15 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-32 -right-32 h-80 w-80 rounded-full bg-violet-500/15 blur-3xl" />
      <MirrorHeader
        theme={theme} onToggleTheme={toggleTheme}
        right={(
          <>
            <span className="hidden font-mono text-xs tabular-nums text-[var(--ink-muted)] sm:block">
              {maskPhoneNumber(number)}
            </span>
            <InstallButton number={number} />
            <button
              type="button" onClick={logout} aria-label="Toka"
              className="rounded-xl border border-[var(--border-strong)] p-2 text-[var(--ink-muted)] transition-colors hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]"
            >
              <LogOut className="h-[18px] w-[18px]" />
            </button>
          </>
        )}
      />
      <div className="relative flex min-h-0 flex-1">
        <aside className={`${active ? 'hidden lg:flex' : 'flex'} w-full shrink-0 flex-col border-r border-[var(--border)] bg-[var(--surface)]/75 shadow-[var(--shadow-card)] backdrop-blur-2xl lg:w-[300px]`}>
          <div className="flex gap-1 p-3 pb-1" role="tablist" aria-label="Xmirror sehemu">
            {tabs.map(t => (
              <button
                key={t.id} type="button" role="tab" aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-2 text-xs font-semibold transition-all ${
                  tab === t.id
                    ? 'bg-[var(--invert-bg)] text-[var(--invert-ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--ink)]'
                }`}
              >
                {t.icon} {t.label}
                {t.locked && <Lock className="h-3 w-3 opacity-70" />}
              </button>
            ))}
          </div>
          {tab === 'chats' && (
            <ChatList
              chats={chats} activeJid={activeJid} numbersUnlocked={numbersUnlocked}
              onSelect={setActiveJid} onProfile={c => setProfileJid(c.info.jid)}
            />
          )}
          {tab === 'groups' && (
            <GroupList
              groups={groups} unlocked={featureUnlocked('groups')} activeJid={activeJid}
              onSelect={setActiveJid} onLocked={() => openLocked('groups')}
            />
          )}
          {tab === 'calls' && (
            <CallList
              calls={calls} lockedCount={lockedCallCount}
              unlocked={featureUnlocked('calls')} numbersUnlocked={numbersUnlocked}
              numbersByKey={numbersByKey} onLocked={() => openLocked('calls')}
            />
          )}
        </aside>
        <main className={`${active ? 'flex' : 'hidden lg:flex'} min-w-0 flex-1 flex-col`}>
          <ChatPane
            chat={active} numbersUnlocked={numbersUnlocked} numbersByKey={numbersByKey}
            mediaUnlocked={featureUnlocked}
            sendUnlocked={featureUnlocked('send')}
            onSend={sendMessage}
            onBack={() => setActiveJid(null)}
            onProfile={c => setProfileJid(c.info.jid)}
            onLocked={openLocked}
          />
        </main>
      </div>
      <InstallPopup number={number} />
      {profileChat && (
        <ProfileModal
          chat={profileChat} numbersUnlocked={numbersUnlocked}
          onClose={() => setProfileJid(null)}
          onLocked={() => { setProfileJid(null); openLocked('numbers'); }}
        />
      )}
      {unlockPackId && unlocks && (
        <UnlockModal
          number={number} token={token} packs={unlocks.packs}
          initialPackId={unlockPackId}
          onClose={() => setUnlockPackId(null)}
          onUnlocked={setUnlocks}
        />
      )}
    </div>
  );
}
