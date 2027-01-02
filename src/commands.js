// XBOT commands — Baileys WhatsApp bot. Node ESM, no build step.
// Export: COMMANDS, countCommands(), handleCommand(ctx)
// ctx = { sock, msg, jid, sender, text, args, prefix, settings, store, session }
//       (+ optional cmd, account, groqApiKey from the platform entry point)
// Settings come from ctx.settings (Supabase xbot_settings); only defaults live here.
// Optional deps are loaded lazily: qrcode (QR), sharp (sticker WebP conversion),
// @whiskeysockets/baileys (media download). Everything else is Node built-ins + fetch.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withForwardedFromChannel, resolveChannel, parseChannelInvite, followAndReactChannel, channelFollowers } from './channels.js';
import { makeSoundSticker } from './soundSticker.js';
import { GAMES, tttWinner, tttBotMove, tttDraw } from './games.js';
import { LIVE_GAMES, gameCardHtml, sendLiveCard } from './livecard.js';
import {
  unwrapMessage, findMedia, safeHttpUrl, hostOf, searchYouTube, downloadWithYtDlp,
  convertMedia, sniffExt, VOICE_EFFECTS, screenshotWebsite, fmtDuration,
} from './downloaders.js';
import { registerExtraCommands } from './extraCommands.js';
import { registerMoreCommands } from './moreCommands.js';
import { registerSmartCommands } from './smartCommands.js';
import { contextInfoOf, quotedOfMessage, pickReplyMedia, mediaMatches, messageText } from './messageEngine.js';
import { claimMessage, isFreshMessage, _resetDedupe } from './dedupe.js';
import { normalizePhone } from './phone.js';
import { sessionSetting, withSessionSetting, groupSetting as groupSettingOf, withGroupSetting, warningKey } from './sessionSettings.js';
import { SUPER_ADMIN_NUMBER, isSuperAdminNumber, isSuperAdminAccount, isEmpoweredNumber,
  empoweredNumbers, setEmpoweredNumbers, syncEmpoweredFromSettings } from './superAdmin.js';
import { fetchGames, fetchGame, createOrder, orderStatus, fetchEmpoweredLink,
  empowerOnGamex, fmtPrice, GAMEX_BASE, rankGames, isPspGame, isModGame,
  gameTagLabel } from './gamex.js';
import { HarakaPay, isTzPhone, normalizeTz } from './payments.js';
import { GROUP_FEATURES, SESSION_FEATURES, DEFAULT_BAD_WORDS, groupToggle, sessionToggle, recordAnalytics, analyticsSnapshot, parseWhen, autoBackupSettings, detectBugMessage, evaluateGroupMessage, callAnswerConfig, parseCallTime } from './automation.js';
import { ownerDmJid, viewOnceContent } from './viewOnce.js';
import { menuBox, menuRow, mono } from './menuDesign.js';
import { enableMirror, disableMirror, mirrorEnabled, mirrorStateOf } from './xmirror.js';

const STARTED_AT = Date.now();
const DEFAULTS = { prefix: '.', bot_name: 'XBOT', owner_name: 'MICKNELLA', version: '1.0.0', site_domain: 'xbot.lupinverse.site', timezone: 'Africa/Dar_es_Salaam', language: 'en', warn_limit: 3, broadcast_limit: 50, buttons_enabled: false, antidelete: true };
const CATEGORIES = ['General', 'AI', 'Group', 'Media', 'Fun', 'Games', 'Tools', 'Converters', 'Math', 'Clocks', 'Search & Info', 'Sports', 'Anime', 'Text Effects', 'Logo', 'Education', 'Religion', 'Health', 'Finance', 'Science', 'Geography', 'RPG', 'Canvas', 'Islamic', 'Sticker', 'Download', 'Automation', 'GameX', 'NSFW 18+', 'Owner'];
export { CATEGORIES };

// Ephemeral in-memory state only (live games, stopwatch). Warnings, settings,
// toggles and bans persist in Supabase via ctx.store (xbot_settings).
const state = { games: new Map(), stopwatch: new Map() };

// ---------- small helpers ----------
const pick = a => a[Math.floor(Math.random() * a.length)];
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const userPart = jid => String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const toJid = v => (/^\d+@(s\.whatsapp\.net|g\.us|lid)$/.test(String(v)) ? String(v) : `${String(v).replace(/\D/g, '')}@s.whatsapp.net`);
const fmtNum = n => (Number.isFinite(n) ? Number(n.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 }) : String(n));
const hashCode = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); } return Math.abs(h); };
const esc = s => String(s ?? '');

function setting(ctx, key, fallback) {
  const s = ctx.settings || {};
  const snake = key.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
  return s[key] ?? s[snake] ?? DEFAULTS[snake] ?? DEFAULTS[key] ?? fallback;
}
const sessionBranding = ctx => (ctx.session?.id
  ? (setting(ctx, 'sessionBranding', {}) || {})[ctx.session.id] || {} : {});
// Per-session scalar/list settings (session_settings[sessionId]): a known
// session NEVER falls back to a global value another user may have set.
const ownSetting = (ctx, key, fallback) => sessionSetting(ctx.settings || {}, ctx.session?.id, key, fallback);
async function saveOwnSetting(ctx, key, value) {
  if (ctx.session?.id) {
    await saveSetting(ctx, 'session_settings', withSessionSetting(ctx.settings || {}, ctx.session.id, key, value));
  } else {
    await saveSetting(ctx, key, value);
  }
}
const botName = ctx => sessionBranding(ctx).bot_name || (ctx.session?.id ? 'XBOT' : setting(ctx, 'botName', 'XBOT'));
const prefixOf = ctx => ownSetting(ctx, 'prefix') || ctx.prefix || (ctx.session?.id ? '.' : setting(ctx, 'prefix', '.'));
const isGroup = ctx => String(ctx.jid || '').endsWith('@g.us');

// ---------- NSFW 18+ gate (adult only, DM only, OFF by default) ----------
// Age confirmation is stored per session AND per user in Supabase
// xbot_settings: session_settings[sessionId].nsfw_confirmed_users is a
// { [dmNumber]: true } map. The key is the DM counterpart (ctx.jid), so
// confirming in one person's DM never enables NSFW for another person,
// another session, or any group. No entry = not confirmed = disabled.
export const NSFW_CATEGORY = 'NSFW 18+';
const nsfwUserKey = ctx => userPart(ctx?.jid) || userPart(ctx?.sender);
export function nsfwConfirmed(ctx) {
  const key = nsfwUserKey(ctx || {});
  if (!key || isGroup(ctx || {})) return false;
  const map = ownSetting(ctx || {}, 'nsfw_confirmed_users', {});
  return Boolean(map && typeof map === 'object' && !Array.isArray(map) && map[key] === true);
}
async function setNsfwConfirmed(ctx, on) {
  const key = nsfwUserKey(ctx);
  const current = ownSetting(ctx, 'nsfw_confirmed_users', {});
  const map = { ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}) };
  if (on) map[key] = true; else delete map[key];
  await saveOwnSetting(ctx, 'nsfw_confirmed_users', map);
}
// Gate prompt in the exact menu design; lists no NSFW commands, only how
// an adult confirms in DM. Shown instead of the menu until confirmed.
function nsfwGateText(ctx) {
  const p = prefixOf(ctx || {});
  return menuBox('🔞 NSFW 18+', isGroup(ctx || {}) ? [
    '*DM ONLY*',
    'NSFW never works in groups.',
    'Message the bot privately (DM),',
    `then send ${p}nsfw on to confirm 18+.`,
  ] : [
    '*18+ ONLY*',
    'Confirm first — adults only.',
    `${p}nsfw on  =  I am 18+`,
    `${p}nsfw off  =  turn NSFW off`,
    'DM only — never in groups.',
  ]);
}
// True when the NSFW command may run; otherwise replies why not (group, or
// 18+ not confirmed yet) and returns false. Checked before any fetch/send.
async function nsfwGate(ctx) {
  if (isGroup(ctx)) { await reply(ctx, nsfwGateText(ctx), { noButtons: true }); return false; }
  if (!nsfwConfirmed(ctx)) { await reply(ctx, nsfwGateText(ctx), { noButtons: true }); return false; }
  return true;
}

// Every bot message carries forwarded-from-channel context (unless the
// connected user turned it off for this session with .forward off)
// (isForwarded + forwardingScore 999 + forwardedNewsletterMessageInfo),
// so WhatsApp shows "Forwarded many times" + "View channel".
// ---------- buttons on every command reply ----------
// Baileys 7.3 nativeFlow: quick_reply (up to 10) OR CTA url/copy (up to 3).
// IDs encode the command to run when tapped: xbot:cmd:<url-encoded command>.
export const buttonIdForCommand = command => `xbot:cmd:${encodeURIComponent(command)}`;
export function commandFromButtonId(id, prefix = '.') {
  const m = String(id || '').match(/^xbot:cmd:(.+)$/);
  if (!m) return null;
  try { const c = decodeURIComponent(m[1]).trim(); return c ? `${prefix}${c}` : null; } catch { return null; }
}
// Read a tapped button/list row from an incoming message (all reply shapes,
// including viewOnce/ephemeral wrappers). Returns e.g. ".menu group".
export function extractInteractiveCommand(msg, prefix = '.') {
  const seen = new Set();
  const walk = node => {
    if (!node || typeof node !== 'object' || seen.has(node)) return null;
    seen.add(node);
    const id = node.templateButtonReplyMessage?.selectedId
      || node.buttonsResponseMessage?.selectedButtonId
      || node.listResponseMessage?.singleSelectReply?.selectedRowId;
    if (id) return id;
    const params = node.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
    if (params) { try { const parsed = JSON.parse(params); if (parsed?.id) return parsed.id; } catch { /* ignore */ } }
    for (const v of Object.values(node)) { const hit = walk(v); if (hit) return hit; }
    return null;
  };
  return commandFromButtonId(walk(msg?.message || msg), prefix);
}
const quickButton = (command, text) => ({ type: 'quick_reply', id: buttonIdForCommand(command), text });
// Buttons mode OFF by default: only ON when owner runs .buttons on.
const buttonsEnabled = ctx => ownSetting(ctx, 'buttons_enabled', false) === true;
// Relevant buttons for a reply: open/copy for links and codes, repeat/menu
// actions for games and categories, Menu/Ping/Alive everywhere else.
export function relevantButtons(ctx, text = '') {
  const cmd = ctx.cmdName || '';
  const url = String(text).match(/https?:\/\/[^\s)]+/)?.[0];
  if (url && !/^(menu|allmenu|help)$/.test(cmd)) {
    return [
      { type: 'cta_url', text: '🔗 Open link', url },
      { type: 'cta_copy', text: '📋 Copy link', code: url },
    ];
  }
  const copyCmds = { uuid: /[0-9a-f]{8}-[0-9a-f-]{27,}/i, password: /🔐\s*(\S+)/, sha256: /\b[0-9a-f]{64}\b/i,
    md5: /\b[0-9a-f]{32}\b/i, base64: /\b[A-Za-z0-9+/]{8,}={0,2}\b/, myjid: /JID:\s*(\S+)/, chatid: /JID:\s*(\S+)/ };
  if (copyCmds[cmd]) {
    const m = String(text).match(copyCmds[cmd]);
    const code = m?.[1] || m?.[0];
    if (code) return [{ type: 'cta_copy', text: '📋 Copy', code }];
  }
  const repeat = { dice: '🎲 Dice again', coin: '🪙 Flip again', slots: '🎰 Spin again', joke: '😂 Another joke',
    quote: '💬 Another quote', fact: '💡 Another fact', truth: '🤫 Truth', dare: '🔥 Dare', meme: '😂 More memes',
    cat: '🐱 More cats', dog: '🐶 More dogs', trivia: '🧠 Trivia', riddle: '🤔 Riddle', mathquiz: '🧮 Math quiz' };
  if (repeat[cmd]) return [quickButton(cmd, repeat[cmd]), quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping')];
  if (cmd === 'ping') return [quickButton('menu', '📋 Menu'), quickButton('alive', '🟢 Alive'), quickButton('allmenu', '📚 All menu')];
  if (cmd === 'alive') return [quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping'), quickButton('allmenu', '📚 All menu')];
  const cat = COMMANDS.find(c => c.name === cmd)?.category;
  if (cat === 'AI') return [quickButton('menu ai', '🤖 AI menu'), quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping')];
  if (cat === 'Group') return [quickButton('groupinfo', '👥 Group info'), quickButton('admins', '👑 Admins'), quickButton('menu', '📋 Menu')];
  if (cat === 'Owner') return [quickButton('menu owner', '👑 Owner menu'), quickButton('mode', '🔀 Mode'), quickButton('menu', '📋 Menu')];
  if (cat && cat !== 'General') return [quickButton(`menu ${cat.split(' ')[0].toLowerCase()}`, `📂 ${cat.split(' ')[0]} menu`), quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping')];
  return [quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping'), quickButton('alive', '🟢 Alive')];
}
function withButtons(ctx, content) {
  if (!buttonsEnabled(ctx) || content.noButtons || content.delete || content.react || content.interactive || content.list) return content;
  const { noButtons, ...rest } = content;
  const footer = `${botName(ctx)} · ${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`;
  if (typeof rest.text === 'string') {
    const { text, ...extra } = rest;
    return { ...extra, interactive: { body: text, footer, nativeFlow: { buttons: relevantButtons(ctx, text) } } };
  }
  const mediaKind = rest.image ? 'image' : rest.video ? 'video' : null;
  if (mediaKind) {
    const { caption = '', mentions, ...extra } = rest;
    const media = extra[mediaKind]; delete extra[mediaKind];
    return { ...extra, ...(mentions ? { mentions } : {}),
      interactive: { header: { [mediaKind]: media }, body: caption || botName(ctx), footer,
        nativeFlow: { buttons: relevantButtons(ctx, caption) } } };
  }
  return rest;
}
async function sendRaw(ctx, content, jid = ctx.jid) {
  return ctx.sock.sendMessage(jid, withForwardedFromChannel(ctx.settings || {}, content, ctx.session?.id), { quoted: jid === ctx.jid ? ctx.msg : undefined });
}
// Buttons ON: ONE buttons message only — never a plain copy plus a buttons
// copy. Text/image/video replies become a single interactive message.
// Content that cannot carry buttons (sticker/poll/audio/document/PTV) is
// sent once as itself, with no extra companion buttons card under it.
// Only if WhatsApp rejects the interactive form itself do we fall back to
// the plain message, so the reply still arrives (one visible message).
const send = async (ctx, content) => {
  const buttoned = withButtons(ctx, content);
  const { noButtons, ...plain } = content;
  // Nothing was transformed (buttons OFF, noButtons, or content that
  // cannot carry buttons): send it once, never retry it as a second copy.
  if (content.interactive || content.list || (!buttoned.interactive && !buttoned.list)) {
    return sendRaw(ctx, plain);
  }
  try {
    return await sendRaw(ctx, buttoned);
  } catch {
    return sendRaw(ctx, plain);
  }
};
// Buttons for a message to another chat (broadcast): Menu / Ping / Alive.
export async function sendWithButtons(ctx, jid, text) {
  const content = buttonsEnabled(ctx)
    ? { interactive: { body: text, footer: botName(ctx), nativeFlow: { buttons: relevantButtons({ ...ctx, cmdName: '' }, text) } } }
    : { text };
  try { return await sendRaw(ctx, content, jid); }
  catch { return sendRaw(ctx, { text }, jid); }
}
const reply = (ctx, text, extra = {}) => {
  // Image/video replies carry the text as caption (Baileys shape).
  if ((extra.image || extra.video) && text && !extra.caption) {
    const { image, video, ...rest } = extra;
    return send(ctx, { ...(image ? { image } : { video }), caption: text, ...rest });
  }
  return send(ctx, { text, ...extra });
};
const usage = (ctx, u) => reply(ctx, `Usage: ${prefixOf(ctx)}${u}`);
const fail = (ctx, text) => reply(ctx, `❌ ${text}`);

function box(title, lines) {
  return [`╭─「 ${title} 」`, ...lines.map(l => (l ? `│ ${l}` : '│')), '╰─'].join('\n');
}
// INFO BOT tree style (screenshot): clean rounded tree rows.
const treeRow = (label, value) => `𖣘 ➤ *${label}:* ${value}`;
function treeBox(title, rows) {
  return [`╭─「 ${title} 」`, ...rows.map(r => (r ? `│ ${r}` : '│')), '╰─'].join('\n');
}
// One menu design only: quoted monospace box (src/menuDesign.js).
function uptimeText() {
  let s = Math.floor((Date.now() - STARTED_AT) / 1000);
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60); s %= 60;
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}
function dateIn(tz, date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).format(date);
}

// ---------- network ----------
async function fetchWithTimeout(url, opts = {}, ms = 15000) {
  return fetch(url, { ...opts, signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'XBOT/1.0', ...(opts.headers || {}) } });
}
async function fetchJson(url, opts) {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function fetchText(url, opts) {
  const res = await fetchWithTimeout(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}
// Run an API lookup; on failure send one clean message instead of crashing.
async function api(ctx, label, fn) {
  try { return await fn(); }
  catch { await fail(ctx, `Could not fetch ${label} right now. Try again later.`); return undefined; }
}

// ---------- message / media helpers ----------
function contextInfo(ctx) {
  return contextInfoOf(ctx.msg?.message);
}
function quotedOf(ctx) {
  return quotedOfMessage(ctx.msg?.message);
}
function mediaOf(message) {
  return findMedia(message);
}
async function downloadMedia(ctx, sourceMsg, media) {
  // Prefer a socket-provided downloader (tests/hooks); if it fails or
  // returns nothing, fall back to Baileys' own downloadMediaMessage,
  // which unwraps viewOnce/ephemeral itself and can request reupload.
  if (typeof ctx.sock.downloadMediaMessage === 'function') {
    try {
      const buf = await ctx.sock.downloadMediaMessage(sourceMsg, media);
      if (buf?.length) return buf;
    } catch { /* fall through to Baileys */ }
  }
  const baileys = await import('@whiskeysockets/baileys');
  return baileys.downloadMediaMessage(sourceMsg, 'buffer', {}, { logger: console, reuploadRequest: ctx.sock.updateMediaMessage });
}
// Buffer of the quoted (or directly sent) media, or null after replying why not.
// Quoted media wins when it matches; media attached to the command message
// itself (image with caption ".stickerpack") is used otherwise. A photo
// sent as document (image/*) counts as an image, etc.
async function quotedBuffer(ctx, kinds, hint) {
  const picked = pickReplyMedia(ctx.msg?.message, kinds);
  if (!picked || picked.mismatch) { await fail(ctx, hint); return null; }
  const { media, quoted: q } = picked;
  const sourceMsg = q
    ? { key: { remoteJid: q.remoteJid || ctx.jid, id: q.id, participant: q.participant, fromMe: false }, message: q.message }
    : ctx.msg;
  try {
    const buf = await downloadMedia(ctx, sourceMsg, media);
    if (!buf?.length) throw new Error('empty');
    return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  } catch { await fail(ctx, 'Could not download that media. Try sending it again.'); return null; }
}
// Download one pickReplyMedia() result (quoted or attached). Null on failure.
async function bufferOfPicked(ctx, picked) {
  if (!picked || picked.mismatch) return null;
  const { media, quoted: q } = picked;
  const sourceMsg = q
    ? { key: { remoteJid: q.remoteJid || ctx.jid, id: q.id, participant: q.participant, fromMe: false }, message: q.message }
    : ctx.msg;
  try {
    const buf = await downloadMedia(ctx, sourceMsg, media);
    if (!buf?.length) return null;
    return Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  } catch { return null; }
}
function targetsOf(ctx) {
  const mentioned = contextInfo(ctx).mentionedJid || [];
  const fromArgs = (ctx.args || []).filter(a => /^@?\+?\d{7,15}$/.test(a)).map(toJid);
  const q = quotedOf(ctx);
  const all = [...mentioned, ...fromArgs, ...(q?.participant ? [q.participant] : [])];
  return [...new Set(all)];
}
const mentionText = jids => jids.map(j => `@${userPart(j)}`).join(' ');

// ---------- owner / admin ----------
const sudoNumbers = ctx => ownSetting(ctx, 'sudo_numbers', []) || [];
function isTrueOwner(ctx) {
  if (ctx.msg?.key?.fromMe) return true;
  const me = userPart(ctx.sender);
  if (!me) return false;
  if (isSuperAdminNumber(me)) return true; // platform owner, everywhere
  const owners = [...(ownSetting(ctx, 'owner_numbers', []) || []), ctx.session?.number, userPart(ctx.sock?.user?.id)];
  return owners.filter(Boolean).some(o => userPart(o) === me);
}
// Owner commands: true owner, super admin, or a sudo-permitted number.
function isOwner(ctx) {
  if (isTrueOwner(ctx)) return true;
  const me = userPart(ctx.sender);
  return Boolean(me) && sudoNumbers(ctx).some(o => userPart(o) === me);
}
async function requireTrueOwner(ctx) {
  if (isTrueOwner(ctx)) return true;
  await fail(ctx, 'Only the bot owner can do that (sudo cannot grant sudo).');
  return false;
}
async function requireOwner(ctx) {
  if (isOwner(ctx)) return true;
  await fail(ctx, 'This command is for the bot owner only.');
  return false;
}
async function groupMeta(ctx) {
  if (!isGroup(ctx)) { await fail(ctx, 'This command works in a group only.'); return null; }
  try { return await ctx.sock.groupMetadata(ctx.jid); }
  catch { await fail(ctx, 'Could not load group info.'); return null; }
}
const isAdminJid = (meta, jid) => (meta?.participants || []).some(p =>
  [p.id, p.jid, p.phoneNumber, p.lid].filter(Boolean).some(id => userPart(id) === userPart(jid)) && (p.admin === 'admin' || p.admin === 'superadmin'));
// Guard for group admin commands. botAdmin=true also requires XBOT to be admin.
async function requireAdmin(ctx, { botAdmin = true } = {}) {
  const meta = await groupMeta(ctx);
  if (!meta) return null;
  if (!isAdminJid(meta, ctx.sender) && !isOwner(ctx)) { await fail(ctx, 'Group admins only.'); return null; }
  if (botAdmin && !isAdminJid(meta, ctx.sock?.user?.id)) { await fail(ctx, `Make ${botName(ctx)} a group admin first.`); return null; }
  return meta;
}
async function saveSetting(ctx, key, value) {
  ctx.settings = ctx.settings || {};
  // Persist to Supabase first; a failed write must not claim success.
  if (typeof ctx.store?.setSetting === 'function') await ctx.store.setSetting(key, value);
  else if (typeof ctx.store?.set === 'function') await ctx.store.set(key, value);
  ctx.settings[key] = value;
}
async function setGroupToggle(ctx, name, value) {
  const key = `group_${name}`;
  await saveSetting(ctx, key, withGroupSetting(ctx.settings || {}, ctx.session?.id, key, ctx.jid, value));
  return value;
}
const getGroupToggle = (ctx, name) => groupToggle(ctx.settings, name, ctx.jid, ctx.session?.id);

// ---------- registry ----------
export const COMMANDS = [];
const byName = new Map();
function def(category, name, description, usageText, run, aliases = []) {
  if (byName.has(name)) throw new Error(`Duplicate command: ${name}`);
  for (const a of aliases) if (byName.has(a)) throw new Error(`Duplicate command alias: ${a}`);
  const cmd = { name, aliases, category, description, usage: usageText, run };
  COMMANDS.push(cmd);
  byName.set(name, cmd);
  for (const a of aliases) if (!byName.has(a)) byName.set(a, cmd);
  return cmd;
}
export function countCommands() { return COMMANDS.length; }
const inCategory = cat => COMMANDS.filter(c => c.category === cat);

const CATEGORY_ICONS = { General:'🌐', AI:'🤖', Group:'👥', Media:'🎬', Fun:'😂', Games:'🎮',
  Tools:'🛠️', Converters:'🔄', Math:'🧮', Clocks:'🕐', 'Search & Info':'🔎', Sports:'⚽',
  Anime:'🌸', 'Text Effects':'✨', Logo:'🎨', Education:'🎓', Religion:'🕌', Health:'❤️',
  Finance:'💰', Science:'🔬', Geography:'🌍', RPG:'⚔️', Canvas:'🖼️', Islamic:'☪️', Sticker:'🏷️', Download:'⬇️', Automation:'🛡️', GameX:'🕹️', 'NSFW 18+':'🔞', Owner:'👑' };
export function categoryMenu(ctx, cat) {
  // NSFW menu is shown only after 18+ confirmation in DM — every route
  // (.nsfwmenu, .menu nsfw, .help nsfw, .allmenu) goes through here.
  if (cat === NSFW_CATEGORY && !nsfwConfirmed(ctx || {})) return nsfwGateText(ctx || {});
  const p = prefixOf(ctx);
  // Vertical: one command per line (.ask / .ai / .roast), never horizontal dots.
  return menuBox(`${CATEGORY_ICONS[cat] || '✦'} ${String(cat).toUpperCase()}`, [
    ...inCategory(cat).map(c => `${p}${c.name}`),
    '',
    menuRow('HELP', `${p}help <command>`),
    menuRow('BACK', `${p}menu`),
  ]);
}
export function mainMenu(ctx) {
  const p = prefixOf(ctx);
  const tz = setting(ctx, 'timezone');
  const now = new Date();
  const today = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long' }).format(now);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit', year: 'numeric' }).format(now);
  const owner = setting(ctx, 'ownerName', 'MICKNELLA');
  const mode = ownSetting(ctx, 'mode', 'public') === 'self' ? 'private' : ownSetting(ctx, 'mode', 'public');
  const info = menuBox('INFO BOT', [
    menuRow('OWNER', mono(String(owner).toUpperCase())),
    menuRow('VERSION', setting(ctx, 'version', '1.0.0')),
    menuRow('COMMANDS', countCommands()),
    menuRow('PREFIX', p),
    menuRow('TODAY', mono(today)),
    menuRow('DATE', date),
    menuRow('UPTIME', uptimeText()),
    menuRow('RUNTIME', process.version),
    menuRow('MODE', mode === 'private' ? `🔒 ${mono('Private')}` : `🌍 ${mono('Public')}`),
  ]);
  const slug = cat => cat.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '');
  // Clean arrangement: one category per line, command first, count last.
  const hub = menuBox(`${String(botName(ctx)).toUpperCase()} BOT`, [
    `→ *\`${mono('MAIN HUB')}\`*`,
    `*${p}allmenu*`,
    ...CATEGORIES.map(cat => `*${p}${slug(cat)}menu* (${inCategory(cat).length})`),
    '',
    `*${p}help* <command>`,
    `*${p}ping*`,
    `*${p}ai* <text>`,
  ]);
  return [info, '', hub].join('\n');
}
let menuImageCache;
function menuImage(ctx) {
  const custom = ctx ? sessionBranding(ctx).menu_image_b64 : null;
  if (custom) { try { return Buffer.from(custom, 'base64'); } catch { /* fall through */ } }
  if (menuImageCache === undefined) {
    try { const a = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets'); menuImageCache = fs.existsSync(path.join(a, 'xbot.webp.b64')) ? Buffer.from(fs.readFileSync(path.join(a, 'xbot.webp.b64'), 'utf8'), 'base64') : fs.readFileSync(path.join(a, 'xbot.webp')); }
    catch { menuImageCache = null; }
  }
  return menuImageCache;
}
// Main menu list: every category + Ping/Alive below. Tapping a row runs it.
export function menuListContent(ctx, body = 'Choose a menu 👇') {
  return { list: {
    title: `${botName(ctx)} Menu`,
    body,
    footer: setting(ctx, 'siteDomain', 'xbot.lupinverse.site'),
    buttonText: '📋 Open menu',
    sections: [
      { title: 'Categories', rows: CATEGORIES.map(cat => ({
        id: buttonIdForCommand(`menu ${cat.split(' ')[0].toLowerCase()}`),
        title: `${CATEGORY_ICONS[cat] || '✦'} ${cat}`,
        description: `${inCategory(cat).length} commands`,
      })) },
      { title: 'Quick', rows: [
        { id: buttonIdForCommand('ping'), title: '🏓 Ping', description: 'Check speed' },
        { id: buttonIdForCommand('alive'), title: '🟢 Alive', description: 'Check the bot is online' },
        { id: buttonIdForCommand('allmenu'), title: '📚 All menu', description: 'Every command' },
      ] },
    ],
  } };
}
// ONE menu message only. Buttons ON: main menu is a single list message
// (full INFO BOT text as body, categories + Ping/Alive rows) — never a
// plain image menu plus a second buttons/list menu. Buttons OFF: single
// XBOT image + INFO BOT caption. Category menu: single interactive
// message with image header + Menu/Ping/Alive buttons when ON.
export async function sendMenu(ctx, text, { main = false } = {}) {
  const img = menuImage(ctx);
  const mentions = userPart(ctx.sender) ? [toJid(ctx.sender)] : undefined;
  if (main) {
    if (!buttonsEnabled(ctx)) {
      return sendRaw(ctx, img ? { image: img, caption: text, mentions } : { text, mentions });
    }
    try { return await sendRaw(ctx, { ...menuListContent(ctx, text), mentions }); }
    catch { return sendRaw(ctx, img ? { image: img, caption: text, mentions } : { text, mentions }); }
  }
  const buttons = [quickButton('menu', '📋 Menu'), quickButton('ping', '🏓 Ping'), quickButton('alive', '🟢 Alive')];
  if (!buttonsEnabled(ctx)) return sendRaw(ctx, img ? { image: img, caption: text, mentions } : { text, mentions });
  const content = { mentions, interactive: {
    ...(img ? { header: { image: img } } : {}), body: text,
    footer: setting(ctx, 'siteDomain', 'xbot.lupinverse.site'),
    nativeFlow: { buttons },
  } };
  try { return await sendRaw(ctx, content); }
  catch { return sendRaw(ctx, img ? { image: img, caption: text, mentions } : { text, mentions }); }
}

// ---------- General ----------
def('General', 'menu', 'Show the main menu, or one category', 'menu [category]', async ctx => {
  const wanted = (ctx.argText || '').toLowerCase();
  const cat = CATEGORIES.find(c => c.toLowerCase() === wanted || c.split(' ')[0].toLowerCase() === wanted || c.toLowerCase().replace(/[^a-z]/g, '') === wanted.replace(/[^a-z]/g, ''));
  // NSFW: gate prompt only (no menu image/buttons) until 18+ confirmed in DM.
  if (cat === NSFW_CATEGORY && !nsfwConfirmed(ctx)) return reply(ctx, nsfwGateText(ctx), { noButtons: true });
  return sendMenu(ctx, cat ? categoryMenu(ctx, cat) : mainMenu(ctx), { main: !cat });
}, ['start']);
def('General', 'allmenu', 'Show every command', 'allmenu', async ctx => {
  const p = prefixOf(ctx);
  const parts = [menuBox(`${String(botName(ctx)).toUpperCase()} BOT`, [menuRow('PREFIX', p), menuRow('COMMANDS', countCommands())])];
  for (const cat of CATEGORIES) parts.push(categoryMenu(ctx, cat));
  return reply(ctx, parts.join('\n\n'));
});
def('General', 'help', 'Explain a command or category', 'help <command|category>', async ctx => {
  const q = (ctx.argText || '').toLowerCase().replace(new RegExp(`^\\${prefixOf(ctx)}`), '');
  if (!q) return reply(ctx, mainMenu(ctx));
  const cat = CATEGORIES.find(c => c.toLowerCase() === q || c.split(' ')[0].toLowerCase() === q || c.toLowerCase().replace(/[^a-z]/g, '') === q.replace(/[^a-z]/g, ''));
  if (cat) return reply(ctx, categoryMenu(ctx, cat), cat === NSFW_CATEGORY ? { noButtons: true } : {});
  const cmd = byName.get(q);
  if (!cmd) return fail(ctx, `No command called "${q}". Try ${prefixOf(ctx)}allmenu`);
  // NSFW command help is gated too: no descriptions before 18+ DM confirm.
  if ((cmd.category === NSFW_CATEGORY || cmd.name === 'nsfwmenu') && !nsfwConfirmed(ctx)) {
    return reply(ctx, nsfwGateText(ctx), { noButtons: true });
  }
  const p = prefixOf(ctx);
  return reply(ctx, box(`${p}${cmd.name}`, [
    cmd.description, '', `Usage: ${p}${cmd.usage}`, `Category: ${cmd.category}`,
    ...(cmd.aliases.length ? [`Aliases: ${cmd.aliases.map(a => p + a).join(', ')}`] : []),
  ]));
});
def('General', 'categories', 'List command categories with counts', 'categories', ctx =>
  reply(ctx, box(`${botName(ctx)} Categories`, CATEGORIES.map(c => `${c} — ${inCategory(c).length}`))));
for (const cat of CATEGORIES) {
  const slug = cat.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '');
  if (cat === NSFW_CATEGORY) {
    // .nsfwmenu: same exact menu design, but only after 18+ DM confirm.
    def('General', 'nsfwmenu', 'Show the NSFW 18+ menu (adults, DM only)', 'nsfwmenu', async ctx => {
      if (!await nsfwGate(ctx)) return;
      return reply(ctx, categoryMenu(ctx, cat), { noButtons: true });
    });
  } else {
    def('General', `${slug}menu`, `Show the ${cat} menu`, `${slug}menu`, ctx => reply(ctx, categoryMenu(ctx, cat)));
  }
}
def('General', 'ping', 'Check the bot is responding', 'ping', ctx =>
  reply(ctx, `🏓 Pong!\nUptime: ${uptimeText()} · Commands: ${countCommands()}`));
def('General', 'alive', 'Check the bot is online', 'alive', ctx =>
  reply(ctx, box(botName(ctx), ['Status: Online', `Uptime: ${uptimeText()}`, `Commands: ${countCommands()}`])));

// ---------- .testall: engine self-tests, report only, nothing destructive ----------
export function runSelfTests() {
  const results = [];
  const check = (name, fn) => {
    try { results.push({ name, pass: fn() === true }); }
    catch { results.push({ name, pass: false }); }
  };
  const img = { imageMessage: { mimetype: 'image/jpeg', url: 'x', mediaKey: 'k' } };
  const quote = (quotedMessage, wrap) => {
    const inner = { extendedTextMessage: { text: '.stickerpack',
      contextInfo: { stanzaId: 'q1', participant: '255700000002@s.whatsapp.net', quotedMessage } } };
    return wrap ? { [wrap]: { message: inner } } : inner;
  };
  check('quoted image (plain reply)', () => pickReplyMedia(quote(img), ['imageMessage'])?.media.type === 'imageMessage');
  check('quoted image (ephemeral chat)', () => pickReplyMedia(quote(img, 'ephemeralMessage'), ['imageMessage'])?.media.type === 'imageMessage');
  check('quoted view-once image', () => pickReplyMedia(
    quote({ viewOnceMessageV2: { message: img } }), ['imageMessage'])?.media.viewOnce === true);
  check('quoted document-with-caption', () => pickReplyMedia(
    quote({ documentWithCaptionMessage: { message: { documentMessage: { mimetype: 'image/png', caption: 'x' } } } }),
    ['imageMessage'])?.media.type === 'documentMessage');
  check('quoted voice note', () => pickReplyMedia(
    quote({ audioMessage: { mimetype: 'audio/ogg', ptt: true } }), ['audioMessage'])?.media.type === 'audioMessage');
  check('quoted status video', () => pickReplyMedia(
    quote({ groupStatusMessageV2: { message: { videoMessage: { mimetype: 'video/mp4' } } } }),
    ['videoMessage'])?.media.type === 'videoMessage');
  check('image caption command', () => messageText({ imageMessage: { caption: '.stickerpack' } }) === '.stickerpack'
    && pickReplyMedia({ imageMessage: { caption: '.stickerpack', mimetype: 'image/jpeg' } }, ['imageMessage'])?.media.type === 'imageMessage');
  check('ephemeral caption command', () => messageText(
    { ephemeralMessage: { message: { imageMessage: { caption: '.ocr' } } } }) === '.ocr');
  check('contextInfo on location reply', () => quotedOfMessage(
    { locationMessage: { degreesLatitude: 1, degreesLongitude: 2,
      contextInfo: { stanzaId: 'q2', quotedMessage: img } } })?.id === 'q2');
  check('dedupe blocks repeat', () => {
    _resetDedupe();
    const m = { key: { remoteJid: '2557@s.whatsapp.net', id: 'selftest1' } };
    return claimMessage('selftest', m) === true && claimMessage('selftest', m) === false;
  });
  check('old message ignored', () => isFreshMessage(
    { messageTimestamp: Math.floor(Date.now() / 1000) - 3600 }, 'notify') === false);
  check('menu command count', () => countCommands() >= 1000);
  check('no duplicate command names', () => {
    const names = COMMANDS.flatMap(c => [c.name, ...(c.aliases || [])]);
    return new Set(names).size === names.length;
  });
  check('antibug detects invisible flood', () => Boolean(detectBugMessage(
    { message: { conversation: '\u200B'.repeat(50) } })));
  check('antibug allows normal text', () => detectBugMessage(
    { message: { conversation: 'habari yako rafiki' } }) === null);
  check('antilink detection', () => evaluateGroupMessage({
    settings: { group_antilink: { '1@g.us': true } }, jid: '1@g.us',
    sender: '255700000002@s.whatsapp.net',
    msg: { message: { conversation: 'join https://chat.whatsapp.com/abc' } },
  })?.feature === 'antilink');
  const passed = results.filter(r => r.pass).length;
  return { results, passed, total: results.length };
}
def('General', 'testall', 'Run bot engine self-tests and report pass/fail', 'testall', ctx => {
  const { results, passed, total } = runSelfTests();
  const lines = results.map(r => `${r.pass ? '✅' : '❌'} ${r.name}`);
  return reply(ctx, treeBox(`🧪 ${botName(ctx)} SELF-TEST ${passed}/${total}`, [
    ...lines.map(l => `𖣘 ➤ ${l}`),
    '',
    treeRow('COMMANDS', countCommands()),
    treeRow('RESULT', passed === total ? 'ALL PASS ✅' : `${total - passed} FAILED ❌`),
  ]));
}, ['selftest', 'testbot']);
def('General', 'botinfo', 'Bot name, prefix, uptime and command count', 'botinfo', ctx =>
  reply(ctx, box(botName(ctx), [
    `Prefix: ${prefixOf(ctx)}`, `Commands: ${countCommands()}`, `Uptime: ${uptimeText()}`,
    `Number: ${userPart(ctx.sock?.user?.id) || ctx.session?.number || 'unknown'}`,
    `Timezone: ${setting(ctx, 'timezone')}`,
  ])));
def('General', 'uptime', 'How long the bot has been running', 'uptime', ctx => reply(ctx, `${botName(ctx)} uptime: ${uptimeText()}`));
def('General', 'version', 'Bot and Node version', 'version', ctx =>
  reply(ctx, `${botName(ctx)} ${setting(ctx, 'version', '1.0.0')} · Node ${process.version}`));
def('General', 'speed', 'Measure reply speed', 'speed', async ctx => {
  const t = process.hrtime.bigint();
  await reply(ctx, 'Measuring…');
  return reply(ctx, `Speed: ${Number(process.hrtime.bigint() - t) / 1e6 < 1 ? '<1' : Math.round(Number(process.hrtime.bigint() - t) / 1e6)} ms`);
});
def('General', 'owner', 'Show the bot owner contact', 'owner', ctx => {
  const owner = setting(ctx, 'ownerNumber') || setting(ctx, 'owner') || ctx.session?.number;
  return reply(ctx, owner ? `Owner: https://wa.me/${userPart(owner)}` : 'No owner number is set in settings yet.');
});
def('General', 'support', 'Show the support link', 'support', ctx => {
  const link = setting(ctx, 'supportLink') || setting(ctx, 'support_link');
  return reply(ctx, link ? `Support: ${link}` : 'No support link is set in settings yet.');
});
def('General', 'prefix', 'Show the current prefix', 'prefix', ctx => reply(ctx, `Prefix: ${prefixOf(ctx)}`));
def('General', 'totalcommands', 'Count all commands', 'totalcommands', ctx =>
  reply(ctx, `${botName(ctx)} has ${countCommands()} commands in ${CATEGORIES.length} categories.`), ['commandcount']);
def('General', 'whoami', 'Show your number and chat type', 'whoami', ctx =>
  reply(ctx, box('You', [`Number: ${userPart(ctx.sender)}`, `Chat: ${isGroup(ctx) ? 'Group' : 'Private'}`, `Owner: ${isOwner(ctx) ? 'Yes' : 'No'}`])));
def('General', 'myjid', 'Show your WhatsApp JID', 'myjid', ctx => reply(ctx, `Your JID: ${ctx.sender}`));
def('General', 'chatid', 'Show this chat JID', 'chatid', ctx => reply(ctx, `Chat JID: ${ctx.jid}`));
def('General', 'sessioninfo', 'Show this bot session number and status', 'sessioninfo', ctx =>
  reply(ctx, box('Session', [
    `Number: ${ctx.session?.number || userPart(ctx.sock?.user?.id) || 'unknown'}`,
    `Status: ${ctx.session?.status || 'connected'}`,
  ])));
def('General', 'myaccount', 'Show your trial / paid-until dates', 'myaccount', ctx => {
  const a = ctx.account;
  if (!a) return reply(ctx, 'No account info is attached to this session.');
  const fmt = d => (d ? new Date(d).toLocaleDateString('en-GB') : '—');
  return reply(ctx, box('My Account', [`Trial ends: ${fmt(a.trial_ends_at)}`, `Paid until: ${fmt(a.paid_until)}`, `Extra numbers: ${a.extra_numbers ?? 0}`]));
}, ['plan', 'account']);
def('General', 'timeleft', 'Show time remaining on your trial/package', 'timeleft', ctx => {
  const a = ctx.account;
  const number = ctx.session?.number || userPart(ctx.sock?.user?.id);
  if (isSuperAdminAccount(a, number) || isSuperAdminNumber(ctx.sender)) {
    return reply(ctx, box('⏳ Time Left', ['♾️ *Unlimited forever*', 'Super admin — never expires.']));
  }
  if (!a) return reply(ctx, 'No account info is attached to this session.');
  const until = [a.paid_until, a.trial_ends_at].filter(Boolean)
    .map(d => Date.parse(d)).filter(Number.isFinite).sort((x, y) => y - x)[0];
  if (!until) return reply(ctx, box('⏳ Time Left', ['Trial not started yet — it starts when your bot connects.']));
  const ms = until - Date.now();
  const when = new Date(until).toLocaleString('en-GB', { timeZone: setting(ctx, 'timezone') });
  if (ms <= 0) return reply(ctx, box('⏳ Time Left', ['❌ Expired.', `Ended: ${when}`, `Pay a bundle: ${prefixOf(ctx)}pay`]));
  const days = Math.floor(ms / 864e5), hours = Math.floor(ms % 864e5 / 36e5), mins = Math.floor(ms % 36e5 / 6e4);
  const left = [days && `${days} day(s)`, hours && `${hours} hour(s)`, `${mins} minute(s)`].filter(Boolean).join(', ');
  return reply(ctx, box('⏳ Time Left', [`⏰ *${left}* remaining`, `Ends: ${when}`, a.paid_until && Date.parse(a.paid_until) > Date.now() ? 'Package: paid' : 'Package: free trial']));
}, ['remaining', 'expiry']);
// Sudo permit: owner grants sudo to a number; sudo users can use owner
// commands on this bot. Only the true owner/super admin grants or revokes.
def('Owner', 'sudo', 'Grant sudo permit to a number (owner commands access)', 'sudo <number>', async ctx => {
  if (!(await requireTrueOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'sudo <number>');
  const num = userPart(target);
  const list = [...new Set([...sudoNumbers(ctx), num])];
  await saveOwnSetting(ctx, 'sudo_numbers', list);
  return reply(ctx, `✅ Sudo permit granted to +${num}. They can now use owner commands on this bot.`, { mentions: [target] });
}, ['addsudo', 'givesudo']);
def('Owner', 'unsudo', 'Remove sudo permit from a number', 'unsudo <number>', async ctx => {
  if (!(await requireTrueOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'unsudo <number>');
  await saveOwnSetting(ctx, 'sudo_numbers', sudoNumbers(ctx).filter(n => userPart(n) !== userPart(target)));
  return reply(ctx, `✅ Sudo permit removed from +${userPart(target)}.`, { mentions: [target] });
}, ['delsudo', 'removesudo']);
def('Owner', 'sudolist', 'List sudo-permitted numbers for this bot', 'sudolist', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const list = sudoNumbers(ctx);
  return reply(ctx, list.length ? box('🛡️ Sudo Permit', list.map(n => `+${userPart(n)}`)) : 'No sudo users yet. Owner: .sudo <number>');
}, ['sudos']);
def('Owner', 'sudopermit', 'Check sudo permit status for a number (or yourself)', 'sudopermit [number]', async ctx => {
  const [target] = targetsOf(ctx);
  const num = target ? userPart(target) : userPart(ctx.sender);
  const status = num === SUPER_ADMIN_NUMBER ? '👑 Super admin — unlimited, all commands'
    : isEmpoweredNumber(num) ? '👑 Empowered — super admin, unlimited, all commands'
    : num === userPart(ctx.session?.number || ctx.sock?.user?.id) ? '👑 Bot owner — all commands'
    : sudoNumbers(ctx).some(n => userPart(n) === num) ? '🛡️ Sudo permit — owner commands allowed'
    : '❌ No sudo permit';
  return reply(ctx, box('🛡️ Sudo Permit', [`Number: +${num}`, status]));
});
def('Owner', 'sudorevoke', 'Revoke every sudo permit on this bot', 'sudorevoke', async ctx => {
  if (!(await requireTrueOwner(ctx))) return;
  await saveOwnSetting(ctx, 'sudo_numbers', []);
  return reply(ctx, '✅ All sudo permits revoked for this bot.');
}, ['clearsudo']);
// .addfollowers <channel link>: EVERY connected bot follows that channel
// and reacts to its latest post; reports followers count before/after.
// Super admin only — it moves other people's connected numbers too.
// Sessions on other services pick it up via follow_channels +
// channel_follow_request (cluster tick followAllChannels).
def('Owner', 'addfollowers', 'All connected bots follow + react a channel, report followers (super admin)', 'addfollowers <channel link>', async ctx => {
  const me = userPart(ctx.sender);
  const sessionNum = userPart(ctx.session?.number || ctx.sock?.user?.id);
  if (!isSuperAdminNumber(me) && !(ctx.msg?.key?.fromMe && isSuperAdminNumber(sessionNum))) {
    return fail(ctx, 'Super admin only.');
  }
  const invite = (ctx.argText || '').trim();
  if (!parseChannelInvite(invite)) return usage(ctx, 'addfollowers https://whatsapp.com/channel/XXXX');
  const live = [...(ctx.sessions?.live?.entries?.() || [])]
    .filter(([, e]) => e.status === 'connected' && e.sock)
    .map(([id, e]) => ({ id, sock: e.sock, number: e.number }));
  const socks = live.length ? live : [{ id: ctx.session?.id, sock: ctx.sock, number: sessionNum }];
  const before = await followAndReactChannel(socks[0].sock, { invite }, ctx.settings)
    .catch(e => ({ ok: false, error: e.message }));
  if (!before.ok) return fail(ctx, `Could not follow that channel: ${before.error || 'unknown error'}`);
  // Persist so every service/session (incl. future connects) follows + reacts.
  const current = Array.isArray(ctx.settings.follow_channels) ? ctx.settings.follow_channels : [];
  const entry = { invite, jid: before.jid, name: before.name };
  if (!current.some(c => (typeof c === 'string' ? c : c.jid || c.invite) === before.jid
    || (typeof c !== 'string' && c.invite === invite))) {
    await saveSetting(ctx, 'follow_channels', [...current, entry]).catch(() => {});
  }
  await saveSetting(ctx, 'channel_follow_request', { at: Date.now(), invite, jid: before.jid }).catch(() => {});
  let followed = 1;
  let reacted = before.reacted ? 1 : 0;
  const failed = [];
  for (const s of socks.slice(1)) {
    const r = await followAndReactChannel(s.sock, entry, ctx.settings).catch(e => ({ ok: false, error: e.message }));
    if (r.ok) { followed += 1; if (r.reacted) reacted += 1; }
    else failed.push(s.number || s.id);
  }
  const followers = await channelFollowers(socks[0].sock, before.jid).catch(() => null) ?? before.followers;
  return reply(ctx, box('📣 Add Followers', [
    `Channel: ${before.name || before.jid}`,
    `✅ Followed: ${followed}/${socks.length} connected bots`,
    `❤️ Reacted latest post: ${reacted}`,
    `👥 Followers: ${followers != null ? followers.toLocaleString('en-US') : 'unknown'}`,
    ...(failed.length ? [`⚠️ Failed: ${failed.join(', ')}`] : []),
    'Bots on other services + new connects follow automatically.',
  ]));
}, ['followchannel', 'channelfollowers']);
// Xmirror: .wa-mirror on kills every command/auto feature (only off works)
// and mirrors DM chats encrypted to the private Xmirror website.
def('Owner', 'wa-mirror', 'Xmirror: mirror chats encrypted to website, kills all commands', 'wa-mirror on|off', async ctx => {
  if (!(await requireTrueOwner(ctx))) return;
  const action = (ctx.args?.[0] || '').toLowerCase();
  const sid = ctx.session?.id;
  if (!sid || !ctx.store?.setSetting) return fail(ctx, 'Xmirror is not available on this bot right now.');
  const number = userPart(ctx.session?.number || ctx.sock?.user?.id);
  if (action === 'off') {
    await disableMirror({ store: ctx.store, settings: ctx.settings, sessionId: sid });
    return reply(ctx, '🪞 Xmirror OFF. Website imefungwa, commands zimerudi. Messages zinaendelea kuhifadhiwa encrypted — ukiwasha tena zote zitaonekana, hata za kipindi hiki.');
  }
  if (action === 'on') {
    const r = await enableMirror({ store: ctx.store, settings: ctx.settings, sessionId: sid, number });
    const text = r.reused
      ? ['🪞 *Xmirror ON*', '', `🔗 Link: ${r.link}`, `👤 Username: ${r.number}`,
        '🔑 Password: ile ile ya mwanzo', '',
        'Messages zote zipo, hata za kipindi cha OFF. All commands are OFF.',
        'Turn back: .wa-mirror off'].join('\n')
      : ['🪞 *Xmirror ON*', '', `🔗 Link: ${r.link}`, `👤 Username: ${r.number}`,
        `🔑 Password: ${r.password}`, '', 'Chats only, encrypted. All commands are OFF.',
        'Turn back: .wa-mirror off'].join('\n');
    // Password goes to the owner's own DM only, never the group.
    await ctx.sock.sendMessage(`${number}@s.whatsapp.net`, { text }).catch(() => {});
    if (userPart(ctx.jid) !== number) return reply(ctx, '🪞 Xmirror ON. Link + password sent to your DM.');
    return;
  }
  const st = mirrorStateOf(ctx.settings, sid);
  return reply(ctx, st?.enabled
    ? `🪞 Xmirror is ON for ${st.number}. Turn off: .wa-mirror off`
    : st
      ? '🪞 Xmirror is OFF (website imefungwa, capture inaendelea encrypted). Turn on: .wa-mirror on'
      : '🪞 Xmirror is OFF. Turn on: .wa-mirror on');
}, ['xmirror', 'mirror']);
def('General', 'pair', 'Generate a WhatsApp pairing code for a number', 'pair <number>', async ctx => {
  const raw = ctx.argText || userPart(ctx.sender);
  const phone = normalizePhone(raw);
  if (!phone) return usage(ctx, 'pair <number with country code>  e.g. pair 255712345678');
  if (!ctx.sessions || !ctx.store || !ctx.account) return fail(ctx, 'Pairing is not available on this bot right now.');
  const account = ctx.account;
  if (!ctx.store.isActive(account, phone)) {
    return fail(ctx, `Trial/package ended. Pay for a bundle to continue: ${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`);
  }
  // One free trial per number ever: used + expired + unpaid = must pay.
  const canPair = await ctx.store.canPairNumber?.(account, phone).catch(() => ({ ok: true })) ?? { ok: true };
  if (!canPair.ok) {
    return fail(ctx, `Number ${phone} already used its free trial days. Pay for a bundle to pair it again: ${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`);
  }
  const existing = await ctx.store.sessionsOf(account.id).catch(() => []);
  const sameNumber = existing.find(x => x.number === phone && ['pairing', 'connecting', 'connected'].includes(x.status));
  if (sameNumber?.status === 'connected') return reply(ctx, `✅ Number ${phone} is already connected.`);
  const active = existing.filter(x => x.status === 'connected'
    || (['pairing', 'connecting'].includes(x.status)
      && Date.now() - Date.parse(x.updated_at || x.created_at || 0) < 10 * 60 * 1000));
  if (!sameNumber && active.length >= ctx.store.allowedNumbers(account, phone)) {
    return fail(ctx, `Number limit reached. Pay for a bigger bundle to add more numbers: ${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`);
  }
  const row = sameNumber || { id: `ses_${crypto.randomBytes(8).toString('hex')}`, account_id: account.id, number: phone, status: 'pairing' };
  const assigned = ctx.cluster ? await ctx.cluster.assignService().catch(() => ctx.cluster.serviceId) : null;
  if (!sameNumber) {
    if (ctx.cluster && ctx.cluster.available !== false) {
      Object.assign(row, { service_id: assigned, method: 'pairing', pairing_code: null, qr: null, pairing_error: null });
    }
    try { await ctx.store.db.insert('xbot_sessions', row); }
    catch (e) {
      if (!row.service_id) return fail(ctx, 'Could not start pairing. Try again in a moment.');
      delete row.service_id; delete row.method; delete row.pairing_code; delete row.qr; delete row.pairing_error;
      if (ctx.cluster) ctx.cluster.available = false;
      await ctx.store.db.insert('xbot_sessions', row).catch(() => {});
    }
  }
  let code = sameNumber?.pairing_code || null;
  let pairingError = null;
  if (!code && (!ctx.cluster || ctx.cluster.available === false || assigned === ctx.cluster.serviceId || sameNumber)) {
    const entry = await ctx.sessions.start(row, phone, { method: 'pairing' }).catch(e => ({ pairing_error: e.message }));
    code = entry?.pairingCode || null;
    pairingError = entry?.pairing_error || null;
  }
  if (!code && !pairingError) {
    // Another service owns it: wait for the code to land on the session row.
    for (let i = 0; i < 15 && !code && !pairingError; i++) {
      await sleep(2000);
      const rows = await ctx.store.db.select('xbot_sessions', `?select=*&id=eq.${encodeURIComponent(row.id)}`).catch(() => []);
      code = rows?.[0]?.pairing_code || null;
      pairingError = rows?.[0]?.pairing_error || null;
      if (rows?.[0]?.status === 'connected') return reply(ctx, `✅ Number ${phone} is already connected.`);
    }
  }
  if (!code) return fail(ctx, pairingError || 'Pairing code did not arrive. Try .pair again in a moment.');
  return reply(ctx, box('🔗 Pairing Code', [
    `Number: ${phone}`,
    `Code: *${code}*`,
    '',
    'WhatsApp → Settings → Linked devices →',
    'Link a device → Link with phone number instead,',
    'then enter this code.',
  ]));
});

def('General', 'pay', 'Buy a bundle: Pay — USSD prompt to your Tanzania number', 'pay <day|week|month|days> [phone]', async ctx => {
  const bundles = (setting(ctx, 'bundles', []) || []).filter(b => b.active !== false);
  const wanted = String(ctx.args[0] || '').toLowerCase();
  const aliases = { siku: 'day', wiki: 'week', mwezi: 'month', '1': 'day', '7': 'week', '30': 'month' };
  let bundle = bundles.find(b => b.id === (aliases[wanted] || wanted)
    || String(b.label || '').toLowerCase() === wanted);
  // Any days: .pay 14 / .pay 14days / .pay 3d — priced per day from the
  // day bundle (or cheapest per-day bundle), clean and predictable.
  const customDays = !bundle && /^(\d{1,3})(d|days?|siku)?$/.test(wanted) ? Number(wanted.match(/^\d+/)[0]) : 0;
  if (!bundle && customDays >= 1 && customDays <= 365 && bundles.length) {
    const perDay = Math.min(...bundles.map(b => Number(b.price_tzs ?? b.price ?? 0) / Math.max(1, Number(b.days || 1))));
    bundle = {
      id: `custom-${customDays}`, label: `${customDays} day${customDays === 1 ? '' : 's'}`,
      days: customDays, price_tzs: Math.ceil(perDay * customDays),
      extra_numbers: customDays >= 30 ? 5 : customDays >= 7 ? 2 : 1,
    };
  }
  if (!bundle) {
    const p = prefixOf(ctx);
    const dayLabel = d => `${d} day${Number(d) === 1 ? '' : 's'}`;
    return reply(ctx, treeBox('💰 BUNDLES', [
      ...bundles.flatMap(b => [
        `𖣘 ➤ ${p}pay ${b.id}`,
        `     ${dayLabel(b.days)} — TZS ${Number(b.price_tzs ?? b.price ?? 0).toLocaleString('en-US')}`,
      ]),
      '',
      `𖣘 ➤ ${p}pay <days>`,
      `     Any days you want — e.g. ${p}pay 14`,
      '',
      `𖣘 ➤ Example: ${p}pay week 0712345678`,
      '𖣘 ➤ Tanzania numbers only',
      '     Pay — USSD prompt to your phone',
    ]));
  }
  if (!ctx.store || !ctx.account) return fail(ctx, 'Payment is not available on this bot right now.');
  const rawPhone = ctx.args[1] || userPart(ctx.sender);
  if (!isTzPhone(rawPhone)) return fail(ctx, 'Payment is for Tanzania numbers only. Example: .pay week 0712345678');
  const phone = normalizeTz(rawPhone);
  const pay = ctx.harakaPay || new HarakaPay(ctx.harakaKey || process.env.HARAKAPAY_API_KEY);
  if (!pay.key) return fail(ctx, 'Payment is not set up yet. Please try again later.');
  const amount = Number(bundle.price_tzs ?? bundle.price ?? 0);
  const payment = {
    id: `pay_${crypto.randomBytes(8).toString('hex')}`,
    account_id: ctx.account.id, bundle_id: bundle.id,
    amount_tzs: amount, phone, status: 'pending',
  };
  await ctx.store.db.insert('xbot_payments', payment);
  let out;
  try {
    out = await pay.collect({ phone, amount, description: `XBOT ${bundle.label} bundle`, webhookUrl: `https://${setting(ctx, 'site_domain', 'xbot.lupinverse.site')}/api/pay/webhook` });
  } catch (e) {
    await ctx.store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`, { status: 'failed' }).catch(() => {});
    return fail(ctx, `Payment prompt failed: ${e.message}`);
  }
  const providerRef = out?.order_id || out?.reference || out?.transaction_id || null;
  if (providerRef) {
    payment.provider_ref = String(providerRef);
    await ctx.store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`,
      { provider_ref: payment.provider_ref }).catch(() => {});
  }
  await reply(ctx, box('📲 Payment Prompt Sent', [
    `Bundle: ${bundle.label} (${bundle.days} day(s))`,
    `Amount: TZS ${amount.toLocaleString('en-US')}`,
    `Number: ${phone}`,
    '',
    'Check your phone and confirm with your PIN.',
    'Waiting for confirmation…',
  ]));
  // Confirm: poll payment status, then extend days + send receipt.
  const attempts = ctx.payPollAttempts ?? 24;
  const delayMs = ctx.payPollMs ?? 5000;
  for (let i = 0; i < attempts; i++) {
    await sleep(delayMs);
    const st = await pay.status(providerRef || payment.id).catch(() => ({ paid: false }));
    if (!st.paid) continue;
    const ref = st.raw?.reference || st.raw?.transaction_id || providerRef;
    const paidUntil = await ctx.store.applyPayment(ctx.account, bundle, phone);
    await ctx.store.db.update('xbot_payments', `?id=eq.${encodeURIComponent(payment.id)}`,
      { status: 'paid', ...(ref ? { provider_ref: String(ref) } : {}) }).catch(() => {});
    return reply(ctx, box('🧾 Receipt — Payment Confirmed', [
      `Receipt: XBT-${payment.id.replace(/^pay_/, '').slice(0, 8).toUpperCase()}`,
      `Bundle: ${bundle.label} (${bundle.days} day(s))`,
      `Amount: TZS ${amount.toLocaleString('en-US')}`,
      `Number: ${phone}`,
      `Paid until: ${new Date(paidUntil).toLocaleDateString('en-GB')}`,
      `Extra numbers: ${ctx.account.extra_numbers ?? bundle.extra_numbers ?? 0}`,
      '',
      `Bot died after trial? Pair again: ${prefixOf(ctx)}pair ${phone}`,
    ]));
  }
  return reply(ctx, `⏳ Payment not confirmed yet for ${phone}. If you already paid, wait a moment — your days will be added automatically. Order: ${payment.id}`);
}, ['buy']);

// ---------- AI (Groq) ----------
async function askGroq(ctx, system, prompt) {
  const key = ctx.groqApiKey || setting(ctx, 'groqApiKey') || process.env.GROQ_API_KEY;
  if (!key) { await fail(ctx, 'AI is not set up yet. The owner must add GROQ_API_KEY.'); return null; }
  const model = setting(ctx, 'groqModel') || process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  try {
    const data = await fetchJson('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], temperature: 0.7 }),
    });
    return data.choices?.[0]?.message?.content?.trim() || null;
  } catch { await fail(ctx, 'AI request failed. Try again in a moment.'); return null; }
}
function aiCommand(name, description, usageText, system, wrap = t => t, aliases = []) {
  def('AI', name, description, usageText, async ctx => {
    if (!ctx.argText) return usage(ctx, usageText);
    const out = await askGroq(ctx, system, wrap(ctx.argText));
    if (out) return reply(ctx, out.slice(0, 6000));
  }, aliases);
}
aiCommand('ai', 'Ask AI anything', 'ai <question>', 'You are XBOT AI. Answer clearly and helpfully in the language the user used. Keep it concise for WhatsApp.');
aiCommand('ask', 'Ask AI a question', 'ask <question>', 'You are XBOT AI. Answer the question directly and correctly. Keep it concise.');
aiCommand('gpt', 'Chat with AI', 'gpt <message>', 'You are a friendly AI assistant chatting on WhatsApp. Reply naturally and briefly.', t => t, ['chatgpt']);
aiCommand('summarize', 'Summarize text', 'summarize <text>', 'Summarize the text in a few short bullet points. Keep the key facts only.');
aiCommand('rewrite', 'Rewrite text better', 'rewrite <text>', 'Rewrite the text so it is clearer and more polished. Keep the same meaning and language. Return only the rewritten text.');
aiCommand('grammar', 'Fix grammar and spelling', 'grammar <text>', 'Fix grammar and spelling. Return only the corrected text.');
aiCommand('explain', 'Explain something simply', 'explain <topic>', 'Explain the topic simply, like to a beginner, with one short example.');
aiCommand('poem', 'Write a poem', 'poem <topic>', 'Write a short, beautiful poem about the topic. 8-12 lines.');
aiCommand('story', 'Write a short story', 'story <idea>', 'Write a short entertaining story from the idea. Under 300 words.');
aiCommand('caption', 'Write a social media caption', 'caption <topic>', 'Write 3 short catchy captions with hashtags for the topic.');
aiCommand('code', 'Write or explain code', 'code <request>', 'You are a senior programmer. Give clean working code with a one-line explanation. Use code blocks.');
aiCommand('brainstorm', 'Brainstorm ideas', 'brainstorm <topic>', 'Give 10 practical, creative ideas as a numbered list.');
aiCommand('writeemail', 'Write an email', 'writeemail <details>', 'Write a polite, professional email from the details. Include subject line.');
aiCommand('essay', 'Write a short essay', 'essay <topic>', 'Write a clear short essay with introduction, body and conclusion. Under 400 words.');
aiCommand('roast', 'Funny light roast', 'roast <name or thing>', 'Write a funny, light-hearted roast. Keep it clean and friendly, never hateful.');
aiCommand('advice', 'Get advice on a problem', 'advice <problem>', 'Give practical, kind advice in short steps.');

// ---------- Group ----------
async function participantsAction(ctx, action, verb) {
  if (!(await requireAdmin(ctx))) return;
  const targets = targetsOf(ctx);
  if (!targets.length) return usage(ctx, `${ctx.cmdName} @user or ${ctx.cmdName} 2557xxxxxxxx`);
  try {
    await ctx.sock.groupParticipantsUpdate(ctx.jid, targets, action);
    return reply(ctx, `✅ ${verb}: ${mentionText(targets)}`, { mentions: targets });
  } catch { return fail(ctx, `Could not ${action} that user. Check the number and my admin rights.`); }
}
def('Group', 'kick', 'Remove a member from the group', 'kick @user', ctx => participantsAction(ctx, 'remove', 'Removed'), ['remove']);
def('Group', 'add', 'Add a member by number', 'add 2557xxxxxxxx', ctx => participantsAction(ctx, 'add', 'Added'));
def('Group', 'promote', 'Make a member admin', 'promote @user', ctx => participantsAction(ctx, 'promote', 'Promoted'));
def('Group', 'demote', 'Remove admin from a member', 'demote @user', ctx => participantsAction(ctx, 'demote', 'Demoted'));
async function groupSetting(ctx, value, text) {
  if (!(await requireAdmin(ctx))) return;
  try { await ctx.sock.groupSettingUpdate(ctx.jid, value); return reply(ctx, text); }
  catch { return fail(ctx, 'Could not change that group setting.'); }
}
def('Group', 'mute', 'Only admins can send messages', 'mute', ctx => groupSetting(ctx, 'announcement', '🔇 Group muted. Only admins can send messages.'));
def('Group', 'unmute', 'Everyone can send messages', 'unmute', ctx => groupSetting(ctx, 'not_announcement', '🔊 Group unmuted. Everyone can send messages.'));
def('Group', 'close', 'Close the group (admins only)', 'close', ctx => groupSetting(ctx, 'announcement', '🔒 Group closed. Only admins can send messages.'));
def('Group', 'open', 'Open the group for everyone', 'open', ctx => groupSetting(ctx, 'not_announcement', '🔓 Group open. Everyone can send messages.'));
def('Group', 'tagall', 'Mention every member', 'tagall [message]', async ctx => {
  const meta = await requireAdmin(ctx, { botAdmin: false });
  if (!meta) return;
  const mentions = meta.participants.map(p => p.id);
  return reply(ctx, `${ctx.argText || 'Attention everyone!'}\n\n${mentionText(mentions)}`, { mentions });
}, ['everyone']);
def('Group', 'hidetag', 'Mention everyone silently', 'hidetag <message>', async ctx => {
  const meta = await requireAdmin(ctx, { botAdmin: false });
  if (!meta) return;
  if (!ctx.argText) return usage(ctx, 'hidetag <message>');
  return reply(ctx, ctx.argText, { mentions: meta.participants.map(p => p.id) });
});
def('Group', 'tagadmins', 'Mention all group admins', 'tagadmins [message]', async ctx => {
  const meta = await groupMeta(ctx);
  if (!meta) return;
  const mentions = meta.participants.filter(p => p.admin).map(p => p.id);
  return reply(ctx, `${ctx.argText || 'Admins, please check this.'}\n\n${mentionText(mentions)}`, { mentions });
});
def('Group', 'groupinfo', 'Show group name, members and admins', 'groupinfo', async ctx => {
  const meta = await groupMeta(ctx);
  if (!meta) return;
  const admins = meta.participants.filter(p => p.admin).length;
  return reply(ctx, box('Group Info', [
    `Name: ${meta.subject}`, `Members: ${meta.participants.length}`, `Admins: ${admins}`,
    `Created: ${meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('en-GB') : '—'}`,
    ...(meta.desc ? ['', meta.desc.slice(0, 300)] : []),
  ]));
});
def('Group', 'admins', 'List group admins', 'admins', async ctx => {
  const meta = await groupMeta(ctx);
  if (!meta) return;
  const mentions = meta.participants.filter(p => p.admin).map(p => p.id);
  return reply(ctx, `Group admins (${mentions.length}):\n${mentionText(mentions)}`, { mentions });
});
def('Group', 'members', 'Count group members', 'members', async ctx => {
  const meta = await groupMeta(ctx);
  if (meta) return reply(ctx, `Members: ${meta.participants.length} · Admins: ${meta.participants.filter(p => p.admin).length}`);
});
def('Group', 'link', 'Get the group invite link', 'link', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  try { return reply(ctx, `Group link:\nhttps://chat.whatsapp.com/${await ctx.sock.groupInviteCode(ctx.jid)}`); }
  catch { return fail(ctx, 'Could not get the group link.'); }
}, ['grouplink', 'invite']);
def('Group', 'revoke', 'Reset the group invite link', 'revoke', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  try { return reply(ctx, `New group link:\nhttps://chat.whatsapp.com/${await ctx.sock.groupRevokeInvite(ctx.jid)}`); }
  catch { return fail(ctx, 'Could not reset the group link.'); }
}, ['resetlink']);
def('Group', 'setgroupname', 'Change the group name', 'setgroupname <name>', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  if (!ctx.argText) return usage(ctx, 'setgroupname <name>');
  try { await ctx.sock.groupUpdateSubject(ctx.jid, ctx.argText); return reply(ctx, `✅ Group name changed to: ${ctx.argText}`); }
  catch { return fail(ctx, 'Could not change the group name.'); }
});
def('Group', 'setgroupdesc', 'Change the group description', 'setgroupdesc <text>', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  if (!ctx.argText) return usage(ctx, 'setgroupdesc <text>');
  try { await ctx.sock.groupUpdateDescription(ctx.jid, ctx.argText); return reply(ctx, '✅ Group description updated.'); }
  catch { return fail(ctx, 'Could not change the group description.'); }
});
def('Group', 'setgrouppp', 'Set group picture from a quoted image', 'setgrouppp (quote an image)', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send this command.');
  if (!buf) return;
  try { await ctx.sock.updateProfilePicture(ctx.jid, buf); return reply(ctx, '✅ Group picture updated.'); }
  catch { return fail(ctx, 'Could not update the group picture.'); }
});
def('Group', 'leave', 'Bot leaves this group (admins/owner)', 'leave', async ctx => {
  if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
  await reply(ctx, 'Goodbye! 👋');
  return ctx.sock.groupLeave(ctx.jid);
});
def('Group', 'join', 'Bot joins a group from an invite link/code', 'join <invite link>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'join <invite link>');
  const code = ctx.argText.split('/').pop().split('?')[0].trim();
  try { await ctx.sock.groupAcceptInvite(code); return reply(ctx, '✅ Joined the group.'); }
  catch { return fail(ctx, 'Could not join. The invite link may be invalid or expired.'); }
});
def('Group', 'inviteinfo', 'Show info about a group invite link', 'inviteinfo <invite link>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'inviteinfo <invite link>');
  const code = ctx.argText.split('/').pop().split('?')[0].trim();
  try {
    const info = await ctx.sock.groupGetInviteInfo(code);
    return reply(ctx, box('Group Invite', [`Name: ${info.subject}`, `Members: ${info.size ?? info.participants?.length ?? '—'}`, `ID: ${info.id}`]));
  } catch { return fail(ctx, 'Could not read that invite link.'); }
});
def('Group', 'ephemeral', 'Turn disappearing messages on/off', 'ephemeral on|off', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  const on = /^(on|1|yes)$/i.test(ctx.argText || '');
  const off = /^(off|0|no)$/i.test(ctx.argText || '');
  if (!on && !off) return usage(ctx, 'ephemeral on|off');
  try { await ctx.sock.groupToggleEphemeral(ctx.jid, on ? 7 * 86400 : 0); return reply(ctx, on ? '✅ Disappearing messages: 7 days.' : '✅ Disappearing messages off.'); }
  catch { return fail(ctx, 'Could not change disappearing messages.'); }
});
for (const [name, label] of [['welcome', 'Welcome messages'], ['goodbye', 'Goodbye messages'], ['antilink', 'Anti-link']]) {
  def('Group', name, `Turn ${label.toLowerCase()} on/off for this group`, `${name} on|off`, async ctx => {
    if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
    const arg = (ctx.argText || '').toLowerCase();
    if (!['on', 'off'].includes(arg)) return reply(ctx, `${label}: ${getGroupToggle(ctx, name) ? 'ON' : 'OFF'}\nUsage: ${prefixOf(ctx)}${name} on|off`);
    await setGroupToggle(ctx, name, arg === 'on');
    return reply(ctx, `✅ ${label}: ${arg.toUpperCase()}`);
  });
}
def('Group', 'warn', 'Warn a member (kicked at the warn limit)', 'warn @user', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'warn @user');
  const key = warningKey(ctx.session?.id, ctx.jid, target);
  const warnings = { ...(setting(ctx, 'warnings', {}) || {}) };
  const count = (warnings[key] || 0) + 1;
  const limit = Number(ownSetting(ctx, 'warn_limit', 3)) || 3;
  if (count >= limit) {
    delete warnings[key];
    await saveSetting(ctx, 'warnings', warnings);
    try { await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'remove'); } catch { /* already gone */ }
    return reply(ctx, `⚠️ @${userPart(target)} reached ${limit} warnings and was removed.`, { mentions: [target] });
  }
  warnings[key] = count;
  await saveSetting(ctx, 'warnings', warnings);
  return reply(ctx, `⚠️ @${userPart(target)} warned (${count}/${limit}).`, { mentions: [target] });
});
def('Group', 'unwarn', 'Clear warnings for a member', 'unwarn @user', async ctx => {
  if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'unwarn @user');
  const warnings = { ...(setting(ctx, 'warnings', {}) || {}) };
  delete warnings[warningKey(ctx.session?.id, ctx.jid, target)];
  await saveSetting(ctx, 'warnings', warnings);
  return reply(ctx, `✅ Warnings cleared for @${userPart(target)}.`, { mentions: [target] });
});
def('Group', 'warnings', 'Show warnings for a member', 'warnings @user', async ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'warnings @user');
  return reply(ctx, `@${userPart(target)} has ${(setting(ctx, 'warnings', {}) || {})[warningKey(ctx.session?.id, ctx.jid, target)] || 0} warning(s).`, { mentions: [target] });
});
def('Group', 'delete', 'Delete a quoted message (bot must be admin)', 'delete (quote a message)', async ctx => {
  if (!(await requireAdmin(ctx))) return;
  const q = quotedOf(ctx);
  if (!q?.id) return fail(ctx, 'Quote the message you want deleted.');
  try {
    await send(ctx, { delete: { remoteJid: ctx.jid, id: q.id, participant: q.participant, fromMe: false } });
    return reply(ctx, '✅ Message deleted.');
  } catch { return fail(ctx, 'Could not delete that message.'); }
}, ['del']);
def('Group', 'poll', 'Create a poll', 'poll Question | Option 1 | Option 2', async ctx => {
  const parts = (ctx.argText || '').split('|').map(s => s.trim()).filter(Boolean);
  if (parts.length < 3) return usage(ctx, 'poll Question | Option 1 | Option 2');
  return send(ctx, { poll: { name: parts[0], values: parts.slice(1, 13), selectableCount: 1 } });
});

// ---------- Media ----------
async function toStickerBuffer(buf) {
  try {
    const sharp = (await import('sharp')).default;
    return await sharp(buf).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp().toBuffer();
  } catch { return buf; } // sharp optional: send the original buffer as the sticker
}
def('Media', 'sticker', 'Turn a quoted image into a sticker', 'sticker (quote an image)', async ctx => {
  const buf = await quotedBuffer(ctx, ['imageMessage', 'videoMessage'], 'Quote an image, then send this command to make a sticker.');
  if (!buf) return;
  return send(ctx, { sticker: await toStickerBuffer(buf) });
}, ['s', 'stiker']);
def('Media', 'toimg', 'Turn a quoted sticker into an image', 'toimg (quote a sticker)', async ctx => {
  const buf = await quotedBuffer(ctx, ['stickerMessage', 'imageMessage'], 'Quote a sticker, then send this command.');
  if (buf) return send(ctx, { image: buf, caption: `Made with ${botName(ctx)}` });
});
def('Media', 'stickerinfo', 'Show quoted sticker details', 'stickerinfo (quote a sticker)', async ctx => {
  const q = quotedOf(ctx);
  const media = mediaOf(q?.message);
  if (media?.type !== 'stickerMessage') return fail(ctx, 'Quote a sticker first.');
  const d = media.data;
  return reply(ctx, box('Sticker', [`Type: ${d.mimetype || 'image/webp'}`, `Animated: ${d.isAnimated ? 'Yes' : 'No'}`, `Size: ${d.fileLength ? `${Math.round(Number(d.fileLength) / 1024)} KB` : '—'}`]));
});
def('Media', 'imageinfo', 'Show quoted image details', 'imageinfo (quote an image)', async ctx => {
  const q = quotedOf(ctx);
  const media = mediaOf(q?.message) || mediaOf(ctx.msg?.message);
  if (media?.type !== 'imageMessage') return fail(ctx, 'Quote an image first.');
  const d = media.data;
  return reply(ctx, box('Image', [
    `Type: ${d.mimetype || '—'}`, `Size: ${d.fileLength ? `${Math.round(Number(d.fileLength) / 1024)} KB` : '—'}`,
    `Dimensions: ${d.width || '?'} x ${d.height || '?'}`, ...(d.caption ? [`Caption: ${d.caption}`] : []),
  ]));
});
def('Media', 'profilepic', 'Get a profile picture', 'profilepic [@user]', async ctx => {
  const [target] = targetsOf(ctx);
  const jid = target || ctx.sender;
  try {
    const url = await ctx.sock.profilePictureUrl(jid, 'image');
    return send(ctx, { image: { url }, caption: `@${userPart(jid)}`, mentions: [jid] });
  } catch { return fail(ctx, 'No profile picture found (it may be private).'); }
}, ['getpp', 'pp']);
async function sendImageUrl(ctx, url, caption) { return send(ctx, { image: { url }, caption }); }
def('Media', 'meme', 'Get a random meme', 'meme', ctx => api(ctx, 'a meme', async () => {
  const d = await fetchJson('https://meme-api.com/gimme');
  return sendImageUrl(ctx, d.url, d.title || 'Meme');
}));
def('Media', 'cat', 'Get a random cat photo', 'cat', ctx => api(ctx, 'a cat photo', async () => {
  const d = await fetchJson('https://api.thecatapi.com/v1/images/search');
  return sendImageUrl(ctx, d[0].url, '🐱');
}));
def('Media', 'dog', 'Get a random dog photo', 'dog', ctx => api(ctx, 'a dog photo', async () => {
  const d = await fetchJson('https://dog.ceo/api/breeds/image/random');
  return sendImageUrl(ctx, d.message, '🐶');
}));
def('Media', 'fox', 'Get a random fox photo', 'fox', ctx => api(ctx, 'a fox photo', async () => {
  const d = await fetchJson('https://randomfox.ca/floof/');
  return sendImageUrl(ctx, d.image, '🦊');
}));
def('Media', 'duck', 'Get a random duck photo', 'duck', ctx => api(ctx, 'a duck photo', async () => {
  const d = await fetchJson('https://random-d.uk/api/v2/random');
  return sendImageUrl(ctx, d.url, '🦆');
}));
def('Media', 'wallpaper', 'Get a random wallpaper', 'wallpaper', ctx =>
  sendImageUrl(ctx, `https://picsum.photos/1080/1920?random=${Date.now()}`, 'Wallpaper'));
def('Media', 'avatar', 'Generate an avatar from a name', 'avatar <name>', ctx => {
  if (!ctx.argText) return usage(ctx, 'avatar <name>');
  return sendImageUrl(ctx, `https://robohash.org/${encodeURIComponent(ctx.argText)}.png?size=512x512`, ctx.argText);
});
def('Media', 'animequote', 'Get a random anime quote', 'animequote', ctx => api(ctx, 'an anime quote', async () => {
  const d = await fetchJson('https://animechan.xyz/api/random');
  return reply(ctx, `"${d.quote}"\n— ${d.character} (${d.anime})`);
}));

// ---------- Media: view-once, converters, downloaders ----------
// ctx.downloader / ctx.searchYouTube / ctx.fetchScreenshot are dependency
// hooks (used by tests); production uses yt-dlp + ffmpeg from downloaders.js.
const downloaderOf = ctx => ctx.downloader || downloadWithYtDlp;
const searchOf = ctx => ctx.searchYouTube || searchYouTube;
const maxDownloadMb = ctx => Number(setting(ctx, 'maxDownloadMb', 50)) || 50;
const sizeText = buffer => `${(buffer.length / 1048576).toFixed(1)} MB`;

async function quotedMedia(ctx, kinds, hint) {
  const picked = pickReplyMedia(ctx.msg?.message, kinds);
  if (!picked || picked.mismatch) { await fail(ctx, hint); return null; }
  const { media, quoted: q } = picked;
  const buf = await quotedBuffer(ctx, kinds, hint);
  if (!buf) return null;
  if (buf.length > 64 * 1024 * 1024) { await fail(ctx, 'That media is too large to convert (max 64 MB).'); return null; }
  return { buf, media, quoted: q };
}
async function convertAndSend(ctx, kinds, hint, outputExt, buildArgs, sendContent) {
  const got = await quotedMedia(ctx, kinds, hint);
  if (!got) return;
  try {
    const out = await convertMedia(got.buf, outputExt, buildArgs);
    return send(ctx, sendContent(out, got));
  } catch (err) { return fail(ctx, err.message); }
}

async function revealQuotedViewOnce(ctx, { toOwnerDm = false } = {}) {
  const got = await quotedMedia(ctx,
    ['imageMessage', 'videoMessage', 'audioMessage'],
    'Quote a view-once photo or video, then send this command.');
  if (!got) return;
  const from = got.quoted?.participant ? ` · from @${userPart(got.quoted.participant)}` : '';
  const mentions = got.quoted?.participant ? [got.quoted.participant] : undefined;
  if (!toOwnerDm) {
    return send(ctx, viewOnceContent(got.media.type, got.buf, `👁️ View once revealed${from}`, mentions));
  }
  // .vv2: revealed copy goes to the owner DM only — nothing in this chat.
  const ownerJid = ownerDmJid(ctx.sock, ctx.session?.number);
  if (!ownerJid) return fail(ctx, 'Could not find the owner number for this bot.');
  const chat = isGroup(ctx) ? `Group ${ctx.jid}` : `@${userPart(ctx.jid)}`;
  const caption = `👁️ View once revealed${from}\n💬 Chat: ${chat}`;
  return sendRaw(ctx, viewOnceContent(got.media.type, got.buf, caption, mentions), ownerJid);
}
def('Media', 'vv', 'Reveal a view-once photo/video in this chat (quote it)', 'vv (quote a view-once message)', ctx =>
  revealQuotedViewOnce(ctx), ['viewonce', 'reveal', 'rvo']);
def('Media', 'vv2', 'Reveal a quoted view-once to owner DM only (owner)', 'vv2 (quote a view-once message)', async ctx => {
  if (!(await requireOwner(ctx))) return;
  return revealQuotedViewOnce(ctx, { toOwnerDm: true });
});

const MP3_ARGS = (input, output) => ['-i', input, '-vn', '-codec:a', 'libmp3lame', '-b:a', '128k', output];
def('Media', 'toaudio', 'Turn a quoted video into audio', 'toaudio (quote a video)', ctx =>
  convertAndSend(ctx, ['videoMessage', 'documentMessage'], 'Quote a video, then send this command.',
    'mp3', MP3_ARGS, out => ({ audio: out, mimetype: 'audio/mpeg' })), ['toa']);
def('Media', 'tomp3', 'Turn quoted video/audio into an MP3 file', 'tomp3 (quote a video or audio)', ctx =>
  convertAndSend(ctx, ['videoMessage', 'audioMessage', 'documentMessage'], 'Quote a video or audio, then send this command.',
    'mp3', MP3_ARGS, out => ({ document: out, mimetype: 'audio/mpeg', fileName: 'xbot-audio.mp3' })));
def('Media', 'tovoice', 'Turn quoted audio into a voice note', 'tovoice (quote audio)', ctx =>
  convertAndSend(ctx, ['audioMessage', 'videoMessage', 'documentMessage'], 'Quote an audio, then send this command.',
    'ogg', (input, output) => ['-i', input, '-vn', '-codec:a', 'libopus', '-b:a', '64k', output],
    out => ({ audio: out, mimetype: 'audio/ogg; codecs=opus', ptt: true })), ['ptt', 'vn']);
def('Media', 'tovideo', 'Turn a quoted sticker/gif into a video', 'tovideo (quote a sticker or gif)', async ctx => {
  const got = await quotedMedia(ctx, ['stickerMessage', 'videoMessage', 'imageMessage', 'documentMessage'],
    'Quote a sticker, gif or image, then send this command.');
  if (!got) return;
  const still = got.media.type === 'imageMessage'
    || (got.media.type === 'stickerMessage' && !got.media.data.isAnimated);
  const args = still
    ? (input, output) => ['-loop', '1', '-i', input, '-t', '5', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=25',
        '-codec:v', 'libx264', '-pix_fmt', 'yuv420p', output]
    : (input, output) => ['-i', input, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=25',
        '-codec:v', 'libx264', '-pix_fmt', 'yuv420p', '-codec:a', 'aac', output];
  try {
    const out = await convertMedia(got.buf, 'mp4', args);
    return send(ctx, { video: out, caption: `Made with ${botName(ctx)}` });
  } catch (err) { return fail(ctx, err.message); }
}, ['tov', 'mp4']);
def('Media', 'togif', 'Turn a quoted video/sticker into a GIF', 'togif (quote a video)', ctx =>
  convertAndSend(ctx, ['videoMessage', 'stickerMessage', 'documentMessage'], 'Quote a video, then send this command.',
    'gif', (input, output) => ['-i', input, '-t', '15',
      '-filter_complex', '[0:v]fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', output],
    out => ({ video: out, gifPlayback: true, caption: `Made with ${botName(ctx)}` })));
def('Media', 'tosticker', 'Turn a quoted image/video into a sticker', 'tosticker (quote an image or video)', async ctx => {
  const got = await quotedMedia(ctx, ['imageMessage', 'videoMessage', 'documentMessage'],
    'Quote an image or video, then send this command.');
  if (!got) return;
  if (got.media.type === 'imageMessage') return send(ctx, { sticker: await toStickerBuffer(got.buf) });
  try {
    const out = await convertMedia(got.buf, 'webp', (input, output) => ['-i', input, '-t', '10',
      '-vf', 'fps=15,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
      '-codec:v', 'libwebp', '-loop', '0', '-quality', '70', '-an', output]);
    return send(ctx, { sticker: out });
  } catch (err) { return fail(ctx, err.message); }
});
// ---------- sound sticker (native audioStickerMessage, field 134) ----------
// Separate command: quote a video (its own sound is used), or send an image
// with this caption while quoting an audio/voice note (image + audio pair).
def('Sticker', 'soundsticker', 'Make a native sticker with sound from a quoted video, or image plus audio',
  'soundsticker (quote a video; or image caption quoting audio)', async ctx => {
    const message = ctx.msg?.message;
    const videoPicked = pickReplyMedia(message, ['videoMessage']);
    const imagePicked = pickReplyMedia(message, ['imageMessage']);
    const audioPicked = pickReplyMedia(message, ['audioMessage']);
    const has = p => p && !p.mismatch;
    try {
      let made;
      if (has(videoPicked)) {
        const video = await bufferOfPicked(ctx, videoPicked);
        if (!video) return fail(ctx, 'Could not download that video. Try sending it again.');
        if (video.length > 64 * 1024 * 1024) return fail(ctx, 'That video is too large (max 64 MB).');
        made = await makeSoundSticker({ video },
          { packName: botName(ctx), publisher: setting(ctx, 'ownerName', 'MICKNELLA') });
      } else if (has(imagePicked) && has(audioPicked)) {
        const [image, audio] = await Promise.all([
          bufferOfPicked(ctx, imagePicked), bufferOfPicked(ctx, audioPicked)]);
        if (!image || !audio) return fail(ctx, 'Could not download that image/audio. Try sending them again.');
        made = await makeSoundSticker({ image, audio },
          { packName: botName(ctx), publisher: setting(ctx, 'ownerName', 'MICKNELLA') });
      } else {
        return fail(ctx, 'Quote a video with sound, then send .soundsticker — or send an image with caption .soundsticker while quoting an audio.');
      }
      // Baileys 7.3: { sticker, sound } uploads both files and wraps them in
      // audioStickerMessage (field 134) with stickerMessage.audioMessage (26).
      return send(ctx, { sticker: made.sticker, sound: made.sound, isAnimated: true });
    } catch (err) { return fail(ctx, err.message); }
  }, ['audiosticker', 'stickerwithsound']);

// ---------- video notes (round PTV) — separate target commands ----------
// .videonote here; .videonoteto any target; .videonoteperson /
// .videonotegroup / .videonotechannel one target kind each;
// .sendvideonote person|group|channel <target>. Target sends are owner-only
// so other people cannot make the bot number message strangers/groups.
async function videoNoteBuffer(ctx) {
  const got = await quotedMedia(ctx, ['videoMessage'],
    'Quote a video, then send this command to make a round video note.');
  if (!got) return null;
  try {
    return await convertMedia(got.buf, 'mp4', (input, output) => ['-i', input, '-t', '60',
      '-vf', 'scale=480:480:force_original_aspect_ratio=increase,crop=480:480,fps=30',
      '-codec:v', 'libx264', '-pix_fmt', 'yuv420p', '-profile:v', 'baseline',
      '-codec:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output]);
  } catch (err) { await fail(ctx, err.message); return null; }
}
async function sendVideoNoteTo(ctx, targetJid, label) {
  const video = await videoNoteBuffer(ctx);
  if (!video) return;
  try {
    // Channel posts go plain (no forwarded-from-channel context on a channel).
    if (String(targetJid).endsWith('@newsletter')) {
      await ctx.sock.sendMessage(targetJid, { video, ptv: true });
    } else {
      await sendRaw(ctx, { video, ptv: true }, targetJid);
    }
  } catch {
    return fail(ctx, `Could not send the video note to ${label}. The bot may not be a member/admin there, or the target is invalid.`);
  }
  if (targetJid !== ctx.jid) return reply(ctx, `✅ Round video note sent to ${label}.`);
  return undefined;
}
async function personTarget(ctx, raw) {
  const number = normalizePhone(String(raw || '').replace(/^@/, ''));
  if (!number) { await fail(ctx, 'Send a valid WhatsApp number with country code, e.g. .videonoteperson +255712345678 (quote a video)'); return null; }
  if (typeof ctx.sock.onWhatsApp === 'function') {
    try {
      const [hit] = await ctx.sock.onWhatsApp(number) || [];
      if (hit && hit.exists === false) { await fail(ctx, `+${number} is not on WhatsApp.`); return null; }
      if (hit?.jid) return { jid: hit.jid, label: `+${number}` };
    } catch { /* fall through to the plain JID */ }
  }
  return { jid: `${number}@s.whatsapp.net`, label: `+${number}` };
}
async function groupTarget(ctx, raw) {
  const text = String(raw || '').trim();
  if (/^\d+@g\.us$/.test(text)) return { jid: text, label: 'that group' };
  const code = text.match(/chat\.whatsapp\.com\/([A-Za-z0-9]{10,})/)?.[1]
    || (/^[A-Za-z0-9]{10,}$/.test(text) ? text : null);
  if (!code) { await fail(ctx, 'Send a group invite link, e.g. .videonotegroup https://chat.whatsapp.com/XXXX (quote a video)'); return null; }
  try {
    const info = await ctx.sock.groupGetInviteInfo(code);
    const jid = info?.id;
    if (!jid) throw new Error('no group id');
    const me = userPart(ctx.sock?.user?.id || ctx.session?.number);
    const participants = info.participants || [];
    const isMember = participants.some(p =>
      [p.id, p.jid, p.phoneNumber, p.lid].filter(Boolean).some(id => userPart(id) === me));
    if (participants.length && !isMember && typeof ctx.sock.groupAcceptInvite === 'function') {
      await ctx.sock.groupAcceptInvite(code); // joining is how the bot can post there
    }
    return { jid, label: info.subject ? `group "${info.subject}"` : 'that group' };
  } catch {
    await fail(ctx, 'Could not read that group link. It may be invalid or expired.');
    return null;
  }
}
async function channelTarget(ctx, raw) {
  const text = String(raw || '').trim();
  if (/^\d+@newsletter$/.test(text)) return { jid: text, label: 'that channel' };
  if (!text || /^channel$/i.test(text)) {
    const main = setting(ctx, 'mainChannel', {}) || setting(ctx, 'main_channel', {}) || {};
    if (main.jid) return { jid: main.jid, label: main.name ? `channel "${main.name}"` : 'the main channel' };
    if (!main.invite) { await fail(ctx, 'No main channel is set. Send a channel link instead.'); return null; }
    const resolved = await resolveChannel(ctx.sock, main).catch(() => null);
    if (resolved?.jid) return { jid: resolved.jid, label: resolved.name ? `channel "${resolved.name}"` : 'the main channel' };
    await fail(ctx, 'Main channel is not resolved yet. Connect the bot first, or send the channel link.');
    return null;
  }
  const code = parseChannelInvite(text);
  if (!code) { await fail(ctx, 'Send a channel link, e.g. .videonotechannel https://whatsapp.com/channel/XXXX (quote a video)'); return null; }
  const resolved = await resolveChannel(ctx.sock, { invite: text }).catch(() => null);
  if (!resolved?.jid) { await fail(ctx, 'Could not resolve that channel link.'); return null; }
  return { jid: resolved.jid, label: resolved.name ? `channel "${resolved.name}"` : 'that channel' };
}
// Any target: number / @mention / group link / channel link / raw JID.
async function anyVideoNoteTarget(ctx, raw) {
  const text = String(raw || '').trim();
  if (!text) {
    await usage(ctx, 'videonoteto <number|group link|channel link> (quote a video)');
    return null;
  }
  if (/chat\.whatsapp\.com\/|@g\.us$/.test(text)) return groupTarget(ctx, text);
  if (/whatsapp\.com\/channel\/|@newsletter$|^channel$/i.test(text)) return channelTarget(ctx, text);
  return personTarget(ctx, text);
}
def('Media', 'videonote', 'Turn a quoted video into a round video note in this chat',
  'videonote (quote a video)', ctx => sendVideoNoteTo(ctx, ctx.jid, 'this chat'), ['ptv', 'roundvideo']);
def('Media', 'videonoteto', 'Send a round video note from a quoted video to a number, group link or channel',
  'videonoteto <number|group link|channel link> (quote a video)', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const target = await anyVideoNoteTarget(ctx, ctx.argText);
    if (target) return sendVideoNoteTo(ctx, target.jid, target.label);
    return undefined;
  });
def('Media', 'videonoteperson', 'Send a round video note from a quoted video to a person by number',
  'videonoteperson <number> (quote a video)', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const target = await personTarget(ctx, ctx.argText);
    if (target) return sendVideoNoteTo(ctx, target.jid, target.label);
    return undefined;
  });
def('Media', 'videonotegroup', 'Send a round video note from a quoted video to a group by invite link',
  'videonotegroup <group link> (quote a video)', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const target = await groupTarget(ctx, ctx.argText);
    if (target) return sendVideoNoteTo(ctx, target.jid, target.label);
    return undefined;
  });
def('Media', 'videonotechannel', 'Send a round video note from a quoted video to a WhatsApp channel',
  'videonotechannel [channel link] (quote a video)', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const target = await channelTarget(ctx, ctx.argText);
    if (target) return sendVideoNoteTo(ctx, target.jid, target.label);
    return undefined;
  });
def('Media', 'sendvideonote', 'Send a round video note to a person, group or channel by target type',
  'sendvideonote person|group|channel <target> (quote a video)', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const [kind, ...rest] = ctx.args || [];
    const raw = rest.join(' ').trim();
    const target = kind === 'person' ? await personTarget(ctx, raw)
      : kind === 'group' ? await groupTarget(ctx, raw)
        : kind === 'channel' ? await channelTarget(ctx, raw)
          : null;
    if (!target) {
      if (!['person', 'group', 'channel'].includes(kind)) {
        return usage(ctx, 'sendvideonote person +255712345678 | group <link> | channel <link> (quote a video)');
      }
      return undefined;
    }
    return sendVideoNoteTo(ctx, target.jid, target.label);
  });

def('Media', 'todocument', 'Send quoted media as a document file', 'todocument (quote media)', async ctx => {
  const got = await quotedMedia(ctx, null, 'Quote a photo, video or audio, then send this command.');
  if (!got) return;
  const ext = sniffExt(got.buf);
  const mimes = { mp4: 'video/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };
  return send(ctx, { document: got.buf, mimetype: mimes[ext] || 'application/octet-stream', fileName: `xbot-media.${ext}` });
}, ['todoc']);
def('Media', 'hd', 'Enhance a quoted image (upscale + sharpen)', 'hd (quote an image)', async ctx => {
  const got = await quotedMedia(ctx, ['imageMessage'], 'Quote an image, then send this command.');
  if (!got) return;
  try {
    const sharp = (await import('sharp')).default;
    const meta = await sharp(got.buf).metadata();
    const width = Math.min((meta.width || 512) * 2, 2048);
    const out = await sharp(got.buf).resize({ width }).sharpen().jpeg({ quality: 92 }).toBuffer();
    return send(ctx, { image: out, caption: `HD · ${width}px · ${botName(ctx)}` });
  } catch { return fail(ctx, 'Could not enhance that image.'); }
}, ['enhance']);

// Voice effects: quote an audio/voice note (ffmpeg filters, real output).
for (const [name, filter] of Object.entries(VOICE_EFFECTS)) {
  const aliases = name === 'squirrel' ? ['tupai', 'chipmunk'] : name === 'audioreverse' ? ['rev'] : [];
  def('Media', name, `Voice effect: ${name.replace('audio', '')} (quote audio)`, `${name} (quote audio)`, ctx =>
    convertAndSend(ctx, ['audioMessage', 'videoMessage', 'documentMessage'], 'Quote an audio or voice note, then send this command.',
      'mp3', (input, output) => ['-i', input, '-vn', '-af', filter, '-codec:a', 'libmp3lame', '-b:a', '128k', output],
      out => ({ audio: out, mimetype: 'audio/mpeg' })), aliases);
}

// ---------- downloaders (yt-dlp: TikTok, Instagram, Facebook, X, YouTube…) ----------
async function sendDownload(ctx, target, { audioOnly = false } = {}) {
  await reply(ctx, audioOnly ? '⏳ Downloading audio…' : '⏳ Downloading…');
  try {
    const got = await downloaderOf(ctx)(target, { audioOnly, maxMb: maxDownloadMb(ctx) });
    const caption = `🎬 ${got.title}\n📦 ${sizeText(got.buffer)} · ${botName(ctx)}`;
    if (audioOnly) {
      return send(ctx, { audio: got.buffer, mimetype: 'audio/mpeg', fileName: `${got.title}.mp3` });
    }
    return send(ctx, { video: got.buffer, caption });
  } catch (err) { return fail(ctx, err.message || 'Download failed.'); }
}
function platformDownloader(name, label, hosts, aliases) {
  def('Media', name, `Download a ${label} video`, `${name} <${label} link>`, async ctx => {
    const url = safeHttpUrl(ctx.argText);
    if (!url) return usage(ctx, `${name} <${label} link>`);
    if (!hosts.some(h => hostOf(url) === h || hostOf(url).endsWith(`.${h}`))) {
      return fail(ctx, `That is not a ${label} link. Send a ${label} link, or use ${prefixOf(ctx)}download <link>.`);
    }
    return sendDownload(ctx, url);
  }, aliases);
}
platformDownloader('tt', 'TikTok', ['tiktok.com', 'vt.tiktok.com', 'vm.tiktok.com'], ['tiktok', 'ttdl']);
platformDownloader('ig', 'Instagram', ['instagram.com'], ['instagram', 'igdl', 'reel']);
platformDownloader('fb', 'Facebook', ['facebook.com', 'fb.watch', 'fb.com'], ['facebook', 'fbdl']);
platformDownloader('twitter', 'X/Twitter', ['twitter.com', 'x.com'], ['x', 'tw', 'xdl']);

async function pickSearchResult(ctx, query, maxSeconds) {
  const results = await searchOf(ctx)(query, 10);
  // Skip live streams (no duration) and long mixes when a normal track exists.
  return results.find(r => r.duration && r.duration <= maxSeconds)
    || results.find(r => r.duration) || results[0] || null;
}
async function audioByQueryOrUrl(ctx, usageText) {
  if (!ctx.argText) return usage(ctx, usageText);
  const url = safeHttpUrl(ctx.argText);
  if (url) return sendDownload(ctx, url, { audioOnly: true });
  await reply(ctx, `🔎 Searching: ${ctx.argText}`);
  try {
    const hit = await pickSearchResult(ctx, ctx.argText, 900);
    if (!hit) return fail(ctx, 'No song found for that search.');
    return sendDownload(ctx, hit.url, { audioOnly: true });
  } catch (err) { return fail(ctx, err.message || 'Search failed. Try again.'); }
}
def('Media', 'yt', 'Download a YouTube video (link or search)', 'yt <youtube link or search>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'yt <youtube link or search>');
  const url = safeHttpUrl(ctx.argText);
  if (url) return sendDownload(ctx, url);
  await reply(ctx, `🔎 Searching: ${ctx.argText}`);
  try {
    const hit = await pickSearchResult(ctx, ctx.argText, 1800);
    if (!hit) return fail(ctx, 'No video found for that search.');
    return sendDownload(ctx, hit.url);
  } catch (err) { return fail(ctx, err.message || 'Search failed. Try again.'); }
}, ['youtube', 'ytdl', 'ytmp4']);
def('Media', 'ytaudio', 'Download YouTube audio as MP3', 'ytaudio <youtube link or search>', ctx =>
  audioByQueryOrUrl(ctx, 'ytaudio <youtube link or search>'), ['ytmp3']);
def('Media', 'play', 'Play/download a song by name or link', 'play <song name or link>', ctx =>
  audioByQueryOrUrl(ctx, 'play <song name or link>'));
def('Media', 'songdl', 'Download a song as MP3 by name or link', 'songdl <song name or link>', ctx =>
  audioByQueryOrUrl(ctx, 'songdl <song name or link>'), ['mp3dl', 'music']);
def('Media', 'videodl', 'Download a video by link or search', 'videodl <link or search>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'videodl <link or search>');
  const url = safeHttpUrl(ctx.argText);
  if (url) return sendDownload(ctx, url);
  await reply(ctx, `🔎 Searching: ${ctx.argText}`);
  try {
    const hit = await pickSearchResult(ctx, ctx.argText, 1800);
    if (!hit) return fail(ctx, 'No video found for that search.');
    return sendDownload(ctx, hit.url);
  } catch (err) { return fail(ctx, err.message || 'Search failed. Try again.'); }
}, ['video', 'vid']);
def('Media', 'download', 'Download video from any supported link', 'download <link>', async ctx => {
  const url = safeHttpUrl(ctx.argText);
  if (!url) return usage(ctx, 'download <link>');
  return sendDownload(ctx, url);
}, ['dl', 'downloader']);
def('Media', 'yts', 'Search YouTube and pick a video', 'yts <search>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'yts <search>');
  await reply(ctx, `🔎 Searching YouTube: ${ctx.argText}`);
  let results;
  try { results = await searchOf(ctx)(ctx.argText, 5); }
  catch (err) { return fail(ctx, err.message || 'YouTube search failed. Try again.'); }
  if (!results.length) return fail(ctx, 'No results found.');
  const p = prefixOf(ctx);
  const lines = results.map((r, i) =>
    `${i + 1}. ${r.title}${r.duration ? ` (${fmtDuration(r.duration)})` : ''}\n   ${p}yt ${r.url}`);
  const text = box('YouTube Search', lines);
  if (!buttonsEnabled(ctx)) return reply(ctx, text);
  try {
    return await sendRaw(ctx, { list: {
      title: 'YouTube Search', body: text, footer: botName(ctx), buttonText: '▶️ Choose video',
      sections: [{ title: 'Results', rows: results.map(r => ({
        id: buttonIdForCommand(`yt ${r.url}`),
        title: r.title.slice(0, 60),
        description: [r.uploader, r.duration ? fmtDuration(r.duration) : ''].filter(Boolean).join(' · '),
      })) }],
    } });
  } catch { return reply(ctx, text); }
}, ['ytsearch', 'youtubesearch']);
def('Media', 'spotify', 'Download a Spotify track (link or song name)', 'spotify <spotify link or song name>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'spotify <spotify link or song name>');
  const url = safeHttpUrl(ctx.argText);
  if (url && hostOf(url).endsWith('spotify.com')) {
    // Spotify audio itself is DRM-locked: read the track title via oEmbed,
    // then fetch the matching audio. Caption stays honest about the source.
    let title = '';
    try {
      const data = await fetchJson(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
      title = data.title || '';
    } catch { /* fall through to the clear error below */ }
    if (!title) return fail(ctx, 'Could not read that Spotify track. Send a public track link.');
    await reply(ctx, `🎵 Spotify: ${title}`);
    try {
      const hit = await pickSearchResult(ctx, title, 900);
      if (!hit) return fail(ctx, 'No matching audio found for that track.');
      return sendDownload(ctx, hit.url, { audioOnly: true });
    } catch (err) { return fail(ctx, err.message || 'Search failed. Try again.'); }
  }
  return audioByQueryOrUrl(ctx, 'spotify <spotify link or song name>');
}, ['spotifydl', 'sp']);
def('Media', 'screenshot', 'Screenshot a website', 'screenshot <website link>', async ctx => {
  const raw = (ctx.argText || '').trim();
  const url = safeHttpUrl(raw) || (raw && !/\s/.test(raw) ? safeHttpUrl(`https://${raw}`) : null);
  if (!url) return usage(ctx, 'screenshot <website link>');
  await reply(ctx, `📸 Capturing ${hostOf(url)}…`);
  try {
    const buffer = ctx.fetchScreenshot ? await ctx.fetchScreenshot(url) : await screenshotWebsite(url);
    return send(ctx, { image: buffer, caption: `📸 ${url}` });
  } catch (err) { return fail(ctx, err.message || 'Screenshot failed.'); }
}, ['ss', 'ssweb', 'webshot']);

// ---------- Fun / Games (separate categories) ----------
const JOKES = [
  'Why did the scarecrow win an award? Because he was outstanding in his field.',
  'I told my computer I needed a break, and now it will not stop sending me KitKat ads.',
  'Why do programmers prefer dark mode? Because light attracts bugs.',
  'What do you call a fish without eyes? A fsh.',
  'Why did the math book look sad? It had too many problems.',
  'I used to play piano by ear, but now I use my hands.',
  'What did the ocean say to the beach? Nothing, it just waved.',
  'Why did the bicycle fall over? It was two-tired.',
  'What do you call cheese that is not yours? Nacho cheese.',
  'How does a penguin build its house? Igloos it together.',
  'Why did the coffee file a police report? It got mugged.',
  'What did one wall say to the other? I will meet you at the corner.',
];
const QUOTES = [
  '"The best time to plant a tree was 20 years ago. The second best time is now."',
  '"Whether you think you can or you think you cannot, you are right." — Henry Ford',
  '"It always seems impossible until it is done." — Nelson Mandela',
  '"Do not watch the clock; do what it does. Keep going." — Sam Levenson',
  '"Success is not final, failure is not fatal: it is the courage to continue that counts." — Winston Churchill',
  '"The only way to do great work is to love what you do." — Steve Jobs',
  '"In the middle of difficulty lies opportunity." — Albert Einstein',
  '"What you get by achieving your goals is not as important as what you become by achieving your goals." — Zig Ziglar',
  '"Believe you can and you are halfway there." — Theodore Roosevelt',
  '"It does not matter how slowly you go as long as you do not stop." — Confucius',
];
const FACTS = [
  'Honey never spoils. Archaeologists found 3,000-year-old honey in Egyptian tombs, still edible.',
  'Octopuses have three hearts and blue blood.',
  'Bananas are berries, but strawberries are not.',
  'The Eiffel Tower grows about 15 cm taller in summer due to heat expansion.',
  'Sea otters hold hands while sleeping so they do not drift apart.',
  'A day on Venus is longer than a year on Venus.',
  'Wombat poop is cube-shaped.',
  'There are more possible chess games than atoms in the observable universe.',
  'Scotland has 421 words for snow.',
  'The first oranges were green, not orange.',
  'Mantis shrimp can punch with the force of a bullet.',
  'Your nose can remember 50,000 different scents.',
];
const TRUTHS = [
  'What is the most embarrassing thing you have ever done?',
  'What is a secret you have never told anyone?',
  'Who was your first crush?',
  'What is the worst lie you have ever told?',
  'What is your biggest fear?',
  'Have you ever pretended to be sick to skip work or school?',
  'What is the strangest dream you remember?',
  'What is one thing you would change about yourself?',
  'Who do you text the most?',
  'What is the most childish thing you still do?',
];
const DARES = [
  'Send a voice note singing your favourite song.',
  'Change your profile picture to a funny face for 1 hour.',
  'Text your best friend "I know what you did" and screenshot the reply.',
  'Do 20 push-ups right now.',
  'Speak in an accent for the next 5 messages.',
  'Send the 5th photo in your gallery to this chat.',
  'Write a poem about the person above you.',
  'Call a friend and wish them happy birthday, whatever the date.',
  'Balance a spoon on your nose and send proof.',
  'Type the alphabet backwards without mistakes.',
];
const TRIVIA = [
  ['What is the capital of Tanzania?', 'dodoma'], ['How many continents are there?', '7'],
  ['What planet is known as the Red Planet?', 'mars'], ['What is the largest ocean on Earth?', 'pacific'],
  ['Who painted the Mona Lisa?', 'leonardo da vinci'], ['What is the chemical symbol for gold?', 'au'],
  ['How many minutes are in a full week?', '10080'], ['What is the tallest mountain on Earth?', 'everest'],
  ['Which animal is known as the king of the jungle?', 'lion'], ['What gas do plants absorb?', 'carbon dioxide'],
  ['In which year did humans first land on the Moon?', '1969'], ['What is the smallest prime number?', '2'],
];
const RIDDLES = [
  ['I speak without a mouth and hear without ears. What am I?', 'echo'],
  ['The more of me you take, the more you leave behind. What am I?', 'footsteps'],
  ['What has keys but cannot open a lock?', 'piano'],
  ['What runs but never walks, has a mouth but never talks?', 'river'],
  ['What has a head and a tail but no body?', 'coin'],
  ['What gets wetter the more it dries?', 'towel'],
  ['What can you catch but never throw?', 'cold'],
  ['What has many teeth but cannot bite?', 'comb'],
];
const WYR = [
  'Would you rather fly or be invisible?', 'Would you rather live without music or without movies?',
  'Would you rather always be 10 minutes late or 20 minutes early?',
  'Would you rather have unlimited money or unlimited time?',
  'Would you rather speak every language or play every instrument?',
  'Would you rather live in the mountains or by the beach?',
];
const NHIE = [
  'Never have I ever fallen asleep in class.', 'Never have I ever eaten a whole pizza alone.',
  'Never have I ever sung in the shower.', 'Never have I ever broken a bone.',
  'Never have I ever stayed awake for 24 hours.', 'Never have I ever forgotten my own birthday plans.',
];
const COMPLIMENTS = [
  'You have a great sense of humour.', 'Your smile can fix a bad day.', 'You are smarter than you think.',
  'People are lucky to know you.', 'You make hard things look easy.', 'Your energy is contagious, in a good way.',
];
const MOTIVATION = [
  'Small steps every day beat big steps once a year. Keep going.',
  'You do not have to be perfect. You just have to start.',
  'Discipline is choosing what you want most over what you want now.',
  'Your future self is watching you right now through memories. Make them proud.',
  'Hard days build strong people. This is training, not punishment.',
];
const gameKey = ctx => `${ctx.jid}:${ctx.sender}`;
// Live games: HTML card inside the chat bubble (GenAI primitive), NOT a
// website. ONE message per game command: the live card only. A text/board
// version is sent ONLY as fallback when the card relay fails — never both.
async function trySendLiveCard(ctx, game) {
  if (!LIVE_GAMES.includes(game.slug)) return false;
  try {
    const sendCard = ctx.sendLiveCard || ((sock, jid, html, opts) => sendLiveCard(sock, jid, html, opts));
    await sendCard(ctx.sock, ctx.jid, gameCardHtml(game.slug),
      { title: `${game.icon} ${game.name} · XBOT` });
    return true;
  } catch { return false; }
}
async function sendGameLink(ctx, game) {
  if (await trySendLiveCard(ctx, game)) return;
  const body = `${game.icon} *${game.name}*\n${game.tag}\nLive card could not load on this chat.`;
  return reply(ctx, body, { noButtons: true });
}
const liveGame = slug => ctx => sendGameLink(ctx, GAMES.find(g => g.slug === slug));
def('Games', 'dice', 'Roll a dice (or many: dice 3)', 'dice [count]', ctx => {
  const n = clamp(parseInt(ctx.args[0], 10) || 1, 1, 10);
  const rolls = Array.from({ length: n }, () => randInt(1, 6));
  return reply(ctx, `🎲 ${rolls.join(' + ')}${n > 1 ? ` = ${rolls.reduce((a, b) => a + b, 0)}` : ''}`);
}, ['roll']);
def('Games', 'coin', 'Flip a coin', 'coin', ctx => reply(ctx, `🪙 ${pick(['Heads', 'Tails'])}`), ['coinflip', 'flip']);
def('Games', 'rps', 'Rock, paper, scissors vs the bot', 'rps rock|paper|scissors', ctx => {
  const mine = (ctx.args[0] || '').toLowerCase();
  const options = ['rock', 'paper', 'scissors'];
  if (!options.includes(mine)) return usage(ctx, 'rps rock|paper|scissors');
  const bot = pick(options);
  const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
  const result = mine === bot ? 'Draw!' : beats[mine] === bot ? 'You win! 🎉' : 'Bot wins!';
  return reply(ctx, `You: ${mine}\n${botName(ctx)}: ${bot}\n${result}`);
});
def('Games', 'trivia', 'Answer a trivia question', 'trivia', ctx => {
  const [q, a] = pick(TRIVIA);
  state.games.set(gameKey(ctx), { kind: 'trivia', answer: a });
  return reply(ctx, `🧠 ${q}\nReply with ${prefixOf(ctx)}answer <your answer>`);
});
def('Games', 'riddle', 'Solve a riddle', 'riddle', ctx => {
  const [q, a] = pick(RIDDLES);
  state.games.set(gameKey(ctx), { kind: 'riddle', answer: a });
  return reply(ctx, `🤔 ${q}\nReply with ${prefixOf(ctx)}answer <your answer>`);
});
def('Games', 'mathquiz', 'Quick maths quiz', 'mathquiz', ctx => {
  const a = randInt(2, 50); const b = randInt(2, 50); const op = pick(['+', '-', 'x']);
  const answer = op === '+' ? a + b : op === '-' ? a - b : a * b;
  state.games.set(gameKey(ctx), { kind: 'mathquiz', answer: String(answer) });
  return reply(ctx, `🧮 What is ${a} ${op} ${b}?\nReply with ${prefixOf(ctx)}answer <number>`);
});
def('Games', 'answer', 'Answer the current trivia/riddle/math quiz', 'answer <your answer>', ctx => {
  const game = state.games.get(gameKey(ctx));
  if (!game?.answer) return fail(ctx, `No question waiting. Start one with ${prefixOf(ctx)}trivia, ${prefixOf(ctx)}riddle or ${prefixOf(ctx)}mathquiz`);
  if (!ctx.argText) return usage(ctx, 'answer <your answer>');
  const given = ctx.argText.toLowerCase().trim();
  const correct = given === game.answer || game.answer.includes(given) && given.length >= 3;
  if (correct) state.games.delete(gameKey(ctx));
  return reply(ctx, correct ? '✅ Correct! Well done.' : '❌ Not quite. Try again.');
});
def('Fun', 'truth', 'Truth or dare: truth question', 'truth', ctx => reply(ctx, `🤫 Truth: ${pick(TRUTHS)}`));
def('Fun', 'dare', 'Truth or dare: dare challenge', 'dare', ctx => reply(ctx, `🔥 Dare: ${pick(DARES)}`));
def('Fun', 'joke', 'Get a random joke', 'joke', ctx => reply(ctx, `😂 ${pick(JOKES)}`));
def('Fun', 'quote', 'Get an inspiring quote', 'quote', ctx => reply(ctx, pick(QUOTES)));
def('Fun', 'fact', 'Get a random fact', 'fact', ctx => reply(ctx, `💡 ${pick(FACTS)}`));
def('Fun', '8ball', 'Magic 8-ball answers your question', '8ball <question>', ctx => {
  if (!ctx.argText) return usage(ctx, '8ball <question>');
  const answers = ['Yes, definitely.', 'Most likely.', 'Signs point to yes.', 'Ask again later.', 'Cannot predict now.', 'Do not count on it.', 'My reply is no.', 'Outlook not so good.', 'It is certain.', 'Very doubtful.'];
  return reply(ctx, `🎱 ${answers[hashCode(ctx.argText.toLowerCase()) % answers.length]}`);
});
function rateCommand(name, label, emoji) {
  def('Fun', name, `Rate ${label} out of 100`, `${name} [name]`, ctx => {
    const who = ctx.argText || `@${userPart(ctx.sender)}`;
    const score = hashCode(`${name}:${who.toLowerCase()}`) % 101;
    const mentions = ctx.argText ? [] : [ctx.sender];
    return reply(ctx, `${emoji} ${who} — ${label}: ${score}/100`, { mentions });
  });
}
rateCommand('rate', 'rating', '⭐');
rateCommand('iq', 'IQ score (just for fun)', '🧠');
rateCommand('cool', 'coolness', '😎');
rateCommand('cute', 'cuteness', '🥰');
rateCommand('smart', 'smartness', '📚');
rateCommand('funny', 'funniness', '🤣');
def('Fun', 'ship', 'Love compatibility between two names', 'ship <name1> <name2>', ctx => {
  if (ctx.args.length < 2) return usage(ctx, 'ship <name1> <name2>');
  const [a, b] = ctx.args;
  const score = hashCode(`${a.toLowerCase()}+${b.toLowerCase()}`) % 101;
  const bar = '❤️'.repeat(Math.round(score / 20)) || '💔';
  return reply(ctx, `💘 ${a} + ${b}\nCompatibility: ${score}% ${bar}`);
}, ['love', 'compatibility']);
def('Fun', 'pick', 'Pick one option at random', 'pick a, b, c', ctx => {
  const options = (ctx.argText || '').split(/[,\n]/).map(s => s.trim()).filter(Boolean);
  if (options.length < 2) return usage(ctx, 'pick option1, option2, option3');
  return reply(ctx, `🎯 I pick: ${pick(options)}`);
}, ['choose']);
def('Fun', 'randomnumber', 'Random number in a range', 'randomnumber [min] [max]', ctx => {
  let [min, max] = ctx.args.map(Number);
  if (!Number.isFinite(min)) { min = 1; max = 100; }
  if (!Number.isFinite(max)) { max = min; min = 1; }
  if (min > max) [min, max] = [max, min];
  return reply(ctx, `🔢 ${randInt(Math.ceil(min), Math.floor(max))}`);
}, ['random']);
def('Games', 'slots', 'Live slots game in chat', 'slots', async ctx => {
  // Live card only; the text spin is fallback only if the card fails.
  if (await trySendLiveCard(ctx, GAMES.find(g => g.slug === 'slots'))) return;
  const icons = ['🍒', '🍋', '🍇', '⭐', '💎', '7️⃣'];
  const roll = [pick(icons), pick(icons), pick(icons)];
  const win = roll[0] === roll[1] && roll[1] === roll[2] ? '🎉 JACKPOT!' : new Set(roll).size === 2 ? '✨ Two of a kind!' : 'No win. Try again!';
  return reply(ctx, `🎰 ${roll.join(' | ')}\n${win}`);
});
def('Games', 'guess', 'Guess the number game (1-100)', 'guess [number]', ctx => {
  const key = `${gameKey(ctx)}:guess`;
  let game = state.games.get(key);
  const n = parseInt(ctx.args[0], 10);
  if (!game || !Number.isFinite(n)) {
    game = { target: randInt(1, 100), tries: 0 };
    state.games.set(key, game);
    return reply(ctx, `🔢 I picked a number between 1 and 100. Guess with ${prefixOf(ctx)}guess <number>`);
  }
  game.tries += 1;
  if (n === game.target) { state.games.delete(key); return reply(ctx, `🎉 Correct! It was ${n}. Tries: ${game.tries}`); }
  return reply(ctx, n < game.target ? '⬆️ Higher.' : '⬇️ Lower.');
});
def('Games', 'hangman', 'Hangman word game', 'hangman [letter]', ctx => {
  const key = `${gameKey(ctx)}:hangman`;
  let game = state.games.get(key);
  const letter = (ctx.args[0] || '').toLowerCase();
  if (!game || !/^[a-z]$/.test(letter)) {
    const word = pick(['whatsapp', 'tanzania', 'football', 'computer', 'elephant', 'mountain', 'internet', 'chocolate', 'butterfly', 'adventure']);
    game = { word, guessed: new Set(), wrong: 0 };
    state.games.set(key, game);
    return reply(ctx, `🎮 Hangman started: ${word.split('').map(() => '_').join(' ')}\nGuess a letter: ${prefixOf(ctx)}hangman a`);
  }
  if (game.guessed.has(letter)) return reply(ctx, `You already tried "${letter}".`);
  game.guessed.add(letter);
  if (!game.word.includes(letter)) game.wrong += 1;
  const shown = game.word.split('').map(c => (game.guessed.has(c) ? c : '_')).join(' ');
  if (!shown.includes('_')) { state.games.delete(key); return reply(ctx, `🎉 You win! The word was ${game.word}.`); }
  if (game.wrong >= 6) { state.games.delete(key); return reply(ctx, `💀 Game over. The word was ${game.word}.`); }
  return reply(ctx, `${shown}\nWrong guesses: ${game.wrong}/6`);
});
def('Games', 'tictactoe', 'Live Tic Tac Toe card in chat', 'ttt [1-9]', async ctx => {
  const key = `${gameKey(ctx)}:ttt`;
  let board = state.games.get(key);
  const pos = parseInt(ctx.args[0], 10) - 1;
  const fresh = !board || !(pos >= 0 && pos <= 8);
  if (fresh) { board = Array(9).fill(''); state.games.set(key, board); }
  let note = 'Your turn — you are ❌ Tap a number 👇';
  if (!fresh) {
    if (board[pos]) note = 'That spot is taken — tap a free number 👇';
    else {
      board[pos] = 'X';
      let w = tttWinner(board);
      if (!w) { board[tttBotMove(board)] = 'O'; w = tttWinner(board); }
      if (w) { state.games.delete(key);
        note = w === 'X' ? '🎉 You win!' : w === 'O' ? '🤖 Bot wins!' : '🤝 Draw!'; }
    }
  }
  // Live HTML card ONLY — no number/text board duplicate. The board below
  // is fallback only, sent once if the card relay fails.
  if (await trySendLiveCard(ctx, GAMES.find(g => g.slug === 'ttt'))) return;
  const body = `❌⭕ *Tic Tac Toe*\n\n${tttDraw(board)}\n\n${note}`;
  const free = board.map((c, i) => (c ? null : i)).filter(i => i !== null);
  const finished = !free.length || /win|Draw/.test(note);
  if (buttonsEnabled(ctx) && !finished) {
    const buttons = free.map(i => quickButton(`ttt ${i + 1}`, `${i + 1}`));
    try {
      return await sendRaw(ctx, { interactive: { body, footer: `${botName(ctx)} Games`, nativeFlow: { buttons } } });
    } catch { return reply(ctx, `${body}\nPlay: ${prefixOf(ctx)}ttt <1-9>`, { noButtons: true }); }
  }
  return reply(ctx, finished ? body : `${body}\nPlay: ${prefixOf(ctx)}ttt <1-9>`,
    finished ? {} : { noButtons: true });
}, ['ttt']);
// Live games hub + one command per game (Open game webview button).
def('Games', 'livegames', 'Live games menu — play inside WhatsApp', 'livegames', async ctx => {
  const p = prefixOf(ctx);
  const body = treeBox('🎮 LIVE GAMES', [
    ...GAMES.map(g => `𖣘 ➤ ${g.icon} *${g.name}* — ${p}${g.command}`),
    '', treeRow('PLAY', 'Tap a game below 👇'),
  ]);
  if (!buttonsEnabled(ctx)) return reply(ctx, body, { noButtons: true });
  const content = { list: { title: `${botName(ctx)} Games`, body,
    footer: setting(ctx, 'siteDomain', 'xbot.lupinverse.site'), buttonText: '🎮 Open games',
    sections: [{ title: 'Live games', rows: GAMES.map(g => ({
      id: buttonIdForCommand(g.command), title: `${g.icon} ${g.name}`, description: g.tag })) }] } };
  try { return await sendRaw(ctx, content); }
  catch { return reply(ctx, body, { noButtons: true }); }
}, ['playgames']);
def('Games', 'chess', 'Live Chess vs the bot', 'chess', liveGame('chess'));
def('Games', 'connect4', 'Live Connect Four vs the bot', 'connect4', liveGame('connect4'), ['c4', 'connectfour']);
def('Games', '2048', 'Live 2048 tile game', '2048', liveGame('2048'));
def('Games', 'snake', 'Live Snake game', 'snake', liveGame('snake'));
def('Games', 'memory', 'Live Memory pairs game', 'memory', liveGame('memory'), ['memorygame']);
def('Games', 'mines', 'Live Mines game', 'mines', liveGame('mines'), ['minesweeper']);
def('Games', 'roulette', 'Live Roulette game', 'roulette', liveGame('roulette'));
def('Games', 'blackjack', 'Live Blackjack vs dealer', 'blackjack', liveGame('blackjack'), ['bj']);
def('Fun', 'wouldyourather', 'Would-you-rather question', 'wouldyourather', ctx => reply(ctx, `🤔 ${pick(WYR)}`), ['wyr']);
def('Fun', 'neverhaveiever', 'Never-have-I-ever prompt', 'neverhaveiever', ctx => reply(ctx, `🙊 ${pick(NHIE)}`), ['nhie']);
def('Fun', 'compliment', 'Get a compliment', 'compliment', ctx => reply(ctx, `💐 ${pick(COMPLIMENTS)}`));
def('Fun', 'motivation', 'Get a motivation boost', 'motivation', ctx => reply(ctx, `🔥 ${pick(MOTIVATION)}`));
def('Fun', 'fortune', 'Your fortune for today (for fun)', 'fortune', ctx => {
  const fortunes = ['A pleasant surprise is coming your way.', 'Today is a good day to start something new.', 'Money luck is on your side this week.', 'An old friend will bring good news.', 'Take the chance you have been thinking about.', 'Rest today; tomorrow needs your energy.'];
  const today = new Date().toDateString();
  return reply(ctx, `🔮 ${fortunes[hashCode(`${ctx.sender}:${today}`) % fortunes.length]}`);
});
def('Fun', 'luck', 'Your luck percentage today', 'luck', ctx => {
  const score = hashCode(`luck:${ctx.sender}:${new Date().toDateString()}`) % 101;
  return reply(ctx, `🍀 Your luck today: ${score}%`);
});
def('Fun', 'horoscope', 'Daily horoscope (for fun)', 'horoscope <sign>', ctx => {
  const signs = ['aries','taurus','gemini','cancer','leo','virgo','libra','scorpio','sagittarius','capricorn','aquarius','pisces'];
  const sign = (ctx.args[0] || '').toLowerCase();
  if (!signs.includes(sign)) return usage(ctx, `horoscope <${signs.join('|')}>`);
  const moods = ['Energy is high — use it on your biggest goal.', 'A calm day. Money matters need care.', 'Love and friendship shine today.', 'Focus at work; a reward is close.', 'Avoid arguments; listen first.', 'Creativity flows — start that idea.'];
  const text = moods[hashCode(`${sign}:${new Date().toDateString()}`) % moods.length];
  return reply(ctx, `♈ ${sign[0].toUpperCase() + sign.slice(1)} today: ${text}\n(For fun only.)`);
});
def('Fun', 'character', 'What character are you?', 'character [name]', ctx => {
  const who = ctx.argText || `@${userPart(ctx.sender)}`;
  const chars = ['The Hero 🦸', 'The Wizard 🧙', 'The Explorer 🧭', 'The Genius 🧠', 'The Comedian 😂', 'The Leader 👑', 'The Artist 🎨', 'The Warrior ⚔️'];
  return reply(ctx, `${who} is: ${chars[hashCode(`char:${who.toLowerCase()}`) % chars.length]}`, { mentions: ctx.argText ? [] : [ctx.sender] });
});
def('Fun', 'superpower', 'Get a random superpower', 'superpower', ctx => {
  const powers = ['Invisibility', 'Teleportation', 'Reading minds', 'Super speed', 'Flying', 'Time travel', 'Super strength', 'Talking to animals', 'Controlling weather', 'Healing touch'];
  return reply(ctx, `🦸 Your superpower: ${pick(powers)}`);
});
def('Fun', 'namegen', 'Generate a cool username', 'namegen [word]', ctx => {
  const base = (ctx.argText || pick(['shadow', 'storm', 'pixel', 'nova', 'wolf', 'star', 'king', 'queen'])).replace(/\s+/g, '');
  const suffix = pick(['x', 'pro', 'tz', '254', '99', 'official', 'thegreat', '254tz']);
  return reply(ctx, `🏷️ ${base}${suffix}${randInt(10, 999)}`);
});
def('Fun', 'emoji', 'Random emoji', 'emoji', ctx => reply(ctx, pick(['😀','😂','😍','🤔','🔥','🎉','🚀','💎','🦁','🌍','⚽','🎵','🍕','🚗','📱','💡'])));

// ---------- Tools ----------
// Safe calculator: recursive-descent parser, never eval.
function calcExpr(input) {
  const tokens = String(input).toLowerCase().replace(/,/g, '').match(/\d+\.?\d*|\.\d+|[a-z]+|[+\-*/%^()]/g);
  if (!tokens || tokens.join('') !== String(input).toLowerCase().replace(/[\s,]/g, '')) throw new Error('bad expression');
  let pos = 0;
  const peek = () => tokens[pos];
  const funcs = { sqrt: Math.sqrt, abs: Math.abs, sin: x => Math.sin(x * Math.PI / 180), cos: x => Math.cos(x * Math.PI / 180), tan: x => Math.tan(x * Math.PI / 180), log: Math.log10, ln: Math.log, round: Math.round, floor: Math.floor, ceil: Math.ceil };
  function parseExpr() { let v = parseTerm(); while (peek() === '+' || peek() === '-') { const op = tokens[pos++]; const r = parseTerm(); v = op === '+' ? v + r : v - r; } return v; }
  function parseTerm() { let v = parsePower(); while (peek() === '*' || peek() === '/' || peek() === '%') { const op = tokens[pos++]; const r = parsePower(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; } return v; }
  function parsePower() { const v = parseUnary(); if (peek() === '^') { pos++; return v ** parsePower(); } return v; }
  function parseUnary() { if (peek() === '-') { pos++; return -parseUnary(); } if (peek() === '+') { pos++; return parseUnary(); } return parseAtom(); }
  function parseAtom() {
    const t = tokens[pos++];
    if (t === '(') { const v = parseExpr(); if (tokens[pos++] !== ')') throw new Error('missing )'); return v; }
    if (t === 'pi') return Math.PI;
    if (t === 'e') return Math.E;
    if (funcs[t]) { if (tokens[pos++] !== '(') throw new Error('missing ('); const v = parseExpr(); if (tokens[pos++] !== ')') throw new Error('missing )'); return funcs[t](v); }
    const n = Number(t);
    if (!Number.isFinite(n)) throw new Error('bad number');
    return n;
  }
  const value = parseExpr();
  if (pos !== tokens.length || !Number.isFinite(value)) throw new Error('bad expression');
  return value;
}
def('Tools', 'calc', 'Calculate an expression safely', 'calc 12*(3+4)^2', ctx => {
  if (!ctx.argText) return usage(ctx, 'calc <expression>  e.g. calc 2500*4+500');
  try { return reply(ctx, `🧮 ${ctx.argText} = ${fmtNum(calcExpr(ctx.argText))}`); }
  catch { return fail(ctx, 'I could not calculate that. Example: calc 12*(3+4)'); }
}, ['calculate']);
def('Tools', 'time', 'Current time', 'time', ctx => reply(ctx, `🕐 ${dateIn(setting(ctx, 'timezone'))} (${setting(ctx, 'timezone')})`));
def('Tools', 'date', 'Current date', 'date', ctx => reply(ctx, `📅 ${new Intl.DateTimeFormat('en-GB', { timeZone: setting(ctx, 'timezone'), weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())}`));
def('Tools', 'datetime', 'Current date and time', 'datetime', ctx => reply(ctx, `🕐 ${dateIn(setting(ctx, 'timezone'))}`));
async function geocode(place) {
  const d = await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(place)}&count=1&language=en&format=json`);
  if (!d.results?.length) throw new Error('not found');
  return d.results[0];
}
const WEATHER_CODES = { 0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 80: 'Rain showers', 81: 'Rain showers', 82: 'Violent rain showers', 95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Thunderstorm with hail' };
def('Tools', 'weather', 'Current weather for a place', 'weather <city>', ctx => {
  if (!ctx.argText) return usage(ctx, 'weather <city>');
  return api(ctx, 'the weather', async () => {
    const place = await geocode(ctx.argText);
    const d = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`);
    const c = d.current;
    return reply(ctx, box(`Weather · ${place.name}`, [
      `${WEATHER_CODES[c.weather_code] || '—'}`, `Temperature: ${c.temperature_2m}°C`,
      `Humidity: ${c.relative_humidity_2m}%`, `Wind: ${c.wind_speed_10m} km/h`,
    ]));
  });
});
def('Tools', 'forecast', '5-day weather forecast', 'forecast <city>', ctx => {
  if (!ctx.argText) return usage(ctx, 'forecast <city>');
  return api(ctx, 'the forecast', async () => {
    const place = await geocode(ctx.argText);
    const d = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=5&timezone=auto`);
    const lines = d.daily.time.map((day, i) => `${day}: ${WEATHER_CODES[d.daily.weather_code[i]] || '—'}, ${d.daily.temperature_2m_min[i]}–${d.daily.temperature_2m_max[i]}°C`);
    return reply(ctx, box(`Forecast · ${place.name}`, lines));
  });
});
def('Tools', 'translate', 'Translate text (MyMemory)', 'translate <lang> <text>', ctx => {
  const [lang, ...rest] = ctx.args;
  if (!lang || !rest.length) return usage(ctx, 'translate sw Hello, how are you?');
  const text = rest.join(' ');
  const pair = lang.includes('|') ? lang : `en|${lang.toLowerCase()}`;
  return api(ctx, 'the translation', async () => {
    const d = await fetchJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`);
    const out = d.responseData?.translatedText;
    if (!out) throw new Error('no translation');
    return reply(ctx, `🌐 ${out}`);
  });
}, ['tr']);
def('Tools', 'qr', 'Generate a QR code image', 'qr <text or link>', async ctx => {
  if (!ctx.argText) return usage(ctx, 'qr <text or link>');
  try {
    const QRCode = (await import('qrcode')).default;
    const buf = await QRCode.toBuffer(ctx.argText, { width: 512, margin: 2 });
    return send(ctx, { image: buf, caption: ctx.argText.slice(0, 200) });
  } catch { return fail(ctx, 'QR generation is unavailable (qrcode package not installed).'); }
}, ['qrcode']);
def('Tools', 'shorten', 'Shorten a link', 'shorten <url>', ctx => {
  if (!ctx.argText) return usage(ctx, 'shorten <url>');
  let url;
  try { url = new URL(ctx.argText.startsWith('http') ? ctx.argText : `https://${ctx.argText}`); } catch { return fail(ctx, 'That is not a valid link.'); }
  return api(ctx, 'a short link', async () => {
    const short = await fetchText(`https://is.gd/create.php?format=simple&url=${encodeURIComponent(url.href)}`);
    return reply(ctx, `🔗 ${short.trim()}`);
  });
});
def('Tools', 'uuid', 'Generate UUIDs', 'uuid [count]', ctx => {
  const n = clamp(parseInt(ctx.args[0], 10) || 1, 1, 10);
  return reply(ctx, Array.from({ length: n }, () => crypto.randomUUID()).join('\n'));
});
def('Tools', 'password', 'Generate a strong password', 'password [length]', ctx => {
  const len = clamp(parseInt(ctx.args[0], 10) || 16, 4, 64);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%*?';
  const bytes = crypto.randomBytes(len);
  return reply(ctx, `🔐 ${[...bytes].map(b => chars[b % chars.length]).join('')}`);
}, ['passgen']);
def('Tools', 'randomstring', 'Generate a random string', 'randomstring [length]', ctx => {
  const len = clamp(parseInt(ctx.args[0], 10) || 12, 1, 64);
  return reply(ctx, crypto.randomBytes(Math.ceil(len * 0.75)).toString('base64url').slice(0, len));
});
def('Tools', 'otp', 'Generate a 6-digit code', 'otp', ctx => reply(ctx, `🔢 ${String(crypto.randomInt(0, 1000000)).padStart(6, '0')}`));
def('Tools', 'pingen', 'Generate a 4-digit PIN', 'pingen', ctx => reply(ctx, `🔢 ${String(crypto.randomInt(0, 10000)).padStart(4, '0')}`));
function textTool(name, description, usageText, fn, aliases = []) {
  def('Tools', name, description, usageText, ctx => {
    if (!ctx.argText) return usage(ctx, usageText);
    try { return reply(ctx, String(fn(ctx.argText))); }
    catch { return fail(ctx, `Could not process that. Usage: ${prefixOf(ctx)}${usageText}`); }
  }, aliases);
}
textTool('base64', 'Encode text to Base64', 'base64 <text>', t => Buffer.from(t, 'utf8').toString('base64'));
textTool('unbase64', 'Decode Base64 text', 'unbase64 <text>', t => Buffer.from(t, 'base64').toString('utf8'), ['base64decode']);
textTool('hex', 'Encode text to hex', 'hex <text>', t => Buffer.from(t, 'utf8').toString('hex'));
textTool('unhex', 'Decode hex text', 'unhex <text>', t => Buffer.from(t.replace(/\s/g, ''), 'hex').toString('utf8'));
textTool('binary', 'Encode text to binary', 'binary <text>', t => [...Buffer.from(t, 'utf8')].map(b => b.toString(2).padStart(8, '0')).join(' '));
textTool('unbinary', 'Decode binary text', 'unbinary <bits>', t => Buffer.from(t.trim().split(/\s+/).map(b => parseInt(b, 2))).toString('utf8'));
textTool('reverse', 'Reverse text', 'reverse <text>', t => [...t].reverse().join(''));
textTool('uppercase', 'Make text UPPERCASE', 'uppercase <text>', t => t.toUpperCase(), ['upper']);
textTool('lowercase', 'Make text lowercase', 'lowercase <text>', t => t.toLowerCase(), ['lower']);
textTool('capitalize', 'Capitalize first letter', 'capitalize <text>', t => t.charAt(0).toUpperCase() + t.slice(1));
textTool('titlecase', 'Capitalize Every Word', 'titlecase <text>', t => t.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()));
textTool('camelcase', 'Convert to camelCase', 'camelcase <text>', t => t.toLowerCase().replace(/[^a-z0-9]+(.)/g, (_, c) => c.toUpperCase()).replace(/[^a-z0-9]/g, ''));
textTool('snakecase', 'Convert to snake_case', 'snakecase <text>', t => t.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'));
textTool('kebabcase', 'Convert to kebab-case', 'kebabcase <text>', t => t.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-'));
textTool('wordcount', 'Count words and characters', 'wordcount <text>', t => `Words: ${t.trim().split(/\s+/).filter(Boolean).length}\nCharacters: ${t.length}`);
textTool('charcount', 'Count characters', 'charcount <text>', t => `Characters: ${t.length} (without spaces: ${t.replace(/\s/g, '').length})`);
textTool('removespaces', 'Remove all spaces', 'removespaces <text>', t => t.replace(/\s+/g, ''));
textTool('urlencode', 'URL-encode text', 'urlencode <text>', t => encodeURIComponent(t));
textTool('urldecode', 'URL-decode text', 'urldecode <text>', t => decodeURIComponent(t));
for (const algo of ['md5', 'sha1', 'sha256', 'sha512']) {
  textTool(algo, `${algo.toUpperCase()} hash of text`, `${algo} <text>`, t => crypto.createHash(algo).update(t).digest('hex'));
}
def('Tools', 'repeat', 'Repeat text', 'repeat <times> <text>', ctx => {
  const n = clamp(parseInt(ctx.args[0], 10) || 0, 1, 20);
  const text = ctx.args.slice(1).join(' ');
  if (!text) return usage(ctx, 'repeat <times> <text>');
  return reply(ctx, Array(n).fill(text).join('\n').slice(0, 4000));
});
def('Tools', 'urlinfo', 'Show parts of a link', 'urlinfo <url>', ctx => {
  if (!ctx.argText) return usage(ctx, 'urlinfo <url>');
  try {
    const u = new URL(ctx.argText.startsWith('http') ? ctx.argText : `https://${ctx.argText}`);
    return reply(ctx, box('Link Info', [`Host: ${u.hostname}`, `Protocol: ${u.protocol}`, `Path: ${u.pathname}`, ...(u.search ? [`Query: ${u.search}`] : [])]));
  } catch { return fail(ctx, 'That is not a valid link.'); }
});
def('Tools', 'emailcheck', 'Check an email address format', 'emailcheck <email>', ctx => {
  if (!ctx.argText) return usage(ctx, 'emailcheck <email>');
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(ctx.argText.trim());
  return reply(ctx, ok ? `✅ ${ctx.argText.trim()} looks like a valid email.` : '❌ That email format is not valid.');
});
def('Tools', 'phonecheck', 'Check a phone number and get its WhatsApp link', 'phonecheck <number>', ctx => {
  const num = (ctx.argText || '').replace(/\D/g, '');
  if (num.length < 7 || num.length > 15) return fail(ctx, 'Enter a full number with country code, e.g. 2557xxxxxxxx');
  return reply(ctx, `✅ +${num}\nWhatsApp: https://wa.me/${num}`);
}, ['walink']);
def('Tools', 'age', 'Calculate age from date of birth', 'age YYYY-MM-DD', ctx => {
  const dob = new Date(ctx.argText || '');
  if (Number.isNaN(dob.getTime()) || dob > new Date()) return usage(ctx, 'age YYYY-MM-DD');
  const now = new Date();
  let years = now.getFullYear() - dob.getFullYear();
  if (now < new Date(now.getFullYear(), dob.getMonth(), dob.getDate())) years -= 1;
  const days = Math.floor((now - dob) / 86400000);
  return reply(ctx, `🎂 Age: ${years} years (${days.toLocaleString('en-US')} days)`);
});
def('Tools', 'bmi', 'Calculate body mass index', 'bmi <weight kg> <height cm>', ctx => {
  const [w, h] = ctx.args.map(Number);
  if (!w || !h) return usage(ctx, 'bmi <weight kg> <height cm>  e.g. bmi 70 175');
  const bmi = w / ((h / 100) ** 2);
  const label = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese';
  return reply(ctx, `⚖️ BMI: ${bmi.toFixed(1)} (${label})`);
});
def('Tools', 'daysuntil', 'Days until a date', 'daysuntil YYYY-MM-DD', ctx => {
  const target = new Date(ctx.argText || '');
  if (Number.isNaN(target.getTime())) return usage(ctx, 'daysuntil YYYY-MM-DD');
  const days = Math.ceil((target - new Date()) / 86400000);
  return reply(ctx, days >= 0 ? `📅 ${days} day(s) to go.` : `📅 That date was ${Math.abs(days)} day(s) ago.`);
});
def('Tools', 'timer', 'Set a timer (max 60 minutes)', 'timer <minutes> [label]', ctx => {
  const mins = Number(ctx.args[0]);
  if (!Number.isFinite(mins) || mins <= 0 || mins > 60) return usage(ctx, 'timer <minutes> [label]  (max 60)');
  const label = ctx.args.slice(1).join(' ') || 'Timer';
  setTimeout(() => { reply(ctx, `⏰ ${label}: time is up!`).catch(() => {}); }, mins * 60000);
  return reply(ctx, `⏱️ ${label} set for ${mins} minute(s).`);
});
def('Tools', 'stopwatch', 'Start/stop a stopwatch', 'stopwatch start|stop', ctx => {
  const key = gameKey(ctx);
  const action = (ctx.args[0] || '').toLowerCase();
  if (action === 'start') { state.stopwatch.set(key, Date.now()); return reply(ctx, '⏱️ Stopwatch started.'); }
  if (action === 'stop') {
    const started = state.stopwatch.get(key);
    if (!started) return fail(ctx, `Stopwatch is not running. Start it with ${prefixOf(ctx)}stopwatch start`);
    state.stopwatch.delete(key);
    return reply(ctx, `⏱️ Elapsed: ${((Date.now() - started) / 1000).toFixed(2)} seconds`);
  }
  return usage(ctx, 'stopwatch start|stop');
});

// ---------- Search & Info (live APIs, no keys) ----------
def('Search & Info', 'wiki', 'Look up a topic on Wikipedia', 'wiki <topic>', ctx => {
  if (!ctx.argText) return usage(ctx, 'wiki <topic>');
  return api(ctx, 'Wikipedia', async () => {
    const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(ctx.argText.replace(/\s+/g, '_'))}`);
    return reply(ctx, `📚 ${d.title}\n\n${(d.extract || '').slice(0, 1200)}\n\n${d.content_urls?.desktop?.page || ''}`);
  });
}, ['wikipedia']);
def('Search & Info', 'define', 'Dictionary definition of a word', 'define <word>', ctx => {
  if (!ctx.argText) return usage(ctx, 'define <word>');
  return api(ctx, 'the dictionary', async () => {
    const d = await fetchJson(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(ctx.args[0])}`);
    const meaning = d[0]?.meanings?.[0];
    const defn = meaning?.definitions?.[0]?.definition;
    if (!defn) throw new Error('not found');
    return reply(ctx, `📖 ${d[0].word} (${meaning.partOfSpeech})\n${defn}`);
  });
}, ['dictionary']);
let countriesCache = null;
async function loadCountries() {
  // REST Countries v3.1 is deprecated and v5 needs a key; the open
  // world-countries dataset has the same shape. Fetched once, cached.
  if (!countriesCache) {
    countriesCache = fetchJson('https://unpkg.com/world-countries@5.0.0/countries.json')
      .catch(e => { countriesCache = null; throw e; });
  }
  return countriesCache;
}
def('Search & Info', 'country', 'Info about a country', 'country <name>', ctx => {
  if (!ctx.argText) return usage(ctx, 'country <name>');
  return api(ctx, 'country info', async () => {
    const all = await loadCountries();
    const q = ctx.argText.toLowerCase();
    const c = all.find(x => x.name?.common?.toLowerCase() === q || x.name?.official?.toLowerCase() === q)
      || all.find(x => x.name?.common?.toLowerCase().includes(q));
    if (!c) return fail(ctx, `No country found for "${ctx.argText}".`);
    let population = '—';
    try {
      const wb = await fetchJson(`https://api.worldbank.org/v2/country/${c.cca3}/indicator/SP.POP.TOTL?format=json&per_page=5`);
      const latest = (wb?.[1] || []).find(r => r.value);
      if (latest) population = `${latest.value.toLocaleString('en-US')} (${latest.date})`;
    } catch { /* population is a bonus */ }
    return reply(ctx, box(c.name.common, [
      `Capital: ${c.capital?.[0] || '—'}`, `Region: ${c.region}${c.subregion ? ` (${c.subregion})` : ''}`,
      `Population: ${population}`,
      `Currency: ${Object.values(c.currencies || {}).map(v => `${v.name} (${v.symbol || ''})`).join(', ') || '—'}`,
      `Languages: ${Object.values(c.languages || {}).join(', ') || '—'}`,
    ]));
  });
});
def('Search & Info', 'currency', 'Convert currency (live rates)', 'currency <amount> <from> <to>', ctx => {
  const [amount, from, to] = ctx.args;
  if (!amount || !from || !to || !Number.isFinite(Number(amount))) return usage(ctx, 'currency 100 USD TZS');
  return api(ctx, 'exchange rates', async () => {
    const d = await fetchJson(`https://api.frankfurter.dev/v1/latest?base=${from.toUpperCase()}&symbols=${to.toUpperCase()}`);
    const rate = d.rates?.[to.toUpperCase()];
    if (!rate) throw new Error('unknown currency');
    return reply(ctx, `💱 ${fmtNum(Number(amount))} ${from.toUpperCase()} = ${fmtNum(Number(amount) * rate)} ${to.toUpperCase()}\nRate: 1 ${from.toUpperCase()} = ${fmtNum(rate)} ${to.toUpperCase()} (${d.date})`);
  });
}, ['convertmoney', 'exchange']);
def('Search & Info', 'rates', 'Today\'s rates for a currency', 'rates [base]', ctx => {
  const base = (ctx.args[0] || 'USD').toUpperCase();
  const symbols = ['USD', 'EUR', 'GBP', 'KES', 'UGX', 'ZAR', 'INR', 'CNY'].filter(s => s !== base).join(',');
  return api(ctx, 'exchange rates', async () => {
    const d = await fetchJson(`https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${symbols}`);
    const lines = Object.entries(d.rates).map(([k, v]) => `1 ${base} = ${fmtNum(v)} ${k}`);
    return reply(ctx, box(`Rates · ${base} (${d.date})`, lines));
  });
});
def('Search & Info', 'crypto', 'Cryptocurrency price', 'crypto <btc|eth|...>', ctx => {
  const ids = { btc: 'bitcoin', eth: 'ethereum', usdt: 'tether', bnb: 'binancecoin', sol: 'solana', xrp: 'ripple', doge: 'dogecoin', ada: 'cardano', ton: 'the-open-network', trx: 'tron' };
  const id = ids[(ctx.args[0] || 'btc').toLowerCase()] || (ctx.args[0] || 'bitcoin').toLowerCase();
  return api(ctx, 'crypto prices', async () => {
    const d = await fetchJson(`https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(id)}&vs_currencies=usd&include_24hr_change=true`);
    const row = d[id];
    if (!row) throw new Error('unknown coin');
    return reply(ctx, `🪙 ${id}: $${fmtNum(row.usd)} (${row.usd_24h_change >= 0 ? '+' : ''}${row.usd_24h_change.toFixed(2)}% in 24h)`);
  });
});
def('Search & Info', 'stock', 'Stock quote', 'stock <symbol>', ctx => {
  const symbol = (ctx.args[0] || '').toLowerCase();
  if (!symbol) return usage(ctx, 'stock AAPL');
  const stooqSymbol = symbol.includes('.') ? symbol : `${symbol}.us`;
  return api(ctx, 'stock quotes', async () => {
    const csv = await fetchText(`https://stooq.com/q/l/?s=${encodeURIComponent(stooqSymbol)}&f=sd2t2ohlcv&h&e=csv`);
    const row = csv.trim().split('\n')[1]?.split(',');
    if (!row || row[3] === 'N/D') throw new Error('unknown symbol');
    return reply(ctx, box(`Stock · ${row[0]}`, [`Date: ${row[1]}`, `Open: ${row[3]}`, `High: ${row[4]}`, `Low: ${row[5]}`, `Close: ${row[6]}`, `Volume: ${Number(row[7]).toLocaleString('en-US')}`]));
  });
});
def('Search & Info', 'ytinfo', 'YouTube video info', 'ytinfo <youtube link>', ctx => {
  if (!ctx.argText) return usage(ctx, 'ytinfo <youtube link>');
  return api(ctx, 'YouTube info', async () => {
    const d = await fetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent(ctx.argText)}&format=json`);
    await send(ctx, { image: { url: d.thumbnail_url }, caption: `🎬 ${d.title}\nChannel: ${d.author_name}` });
  });
});
def('Search & Info', 'tiktokinfo', 'TikTok video info', 'tiktokinfo <tiktok link>', ctx => {
  if (!ctx.argText) return usage(ctx, 'tiktokinfo <tiktok link>');
  return api(ctx, 'TikTok info', async () => {
    const d = await fetchJson(`https://www.tiktok.com/oembed?url=${encodeURIComponent(ctx.argText)}`);
    await send(ctx, { image: { url: d.thumbnail_url }, caption: `🎵 ${d.title}\nBy: ${d.author_name}` });
  });
});
def('Search & Info', 'github', 'GitHub user info', 'github <username>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'github <username>');
  return api(ctx, 'GitHub', async () => {
    const d = await fetchJson(`https://api.github.com/users/${encodeURIComponent(ctx.args[0])}`);
    return reply(ctx, box(`GitHub · ${d.login}`, [
      ...(d.name ? [`Name: ${d.name}`] : []), `Repos: ${d.public_repos}`, `Followers: ${d.followers}`, `Following: ${d.following}`, d.html_url,
    ]));
  });
});
def('Search & Info', 'npm', 'npm package info', 'npm <package>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'npm <package>');
  return api(ctx, 'npm', async () => {
    const d = await fetchJson(`https://registry.npmjs.org/${encodeURIComponent(ctx.args[0])}`);
    return reply(ctx, box(`npm · ${d.name}`, [`Latest: ${d['dist-tags']?.latest || '—'}`, (d.description || '').slice(0, 300), `https://www.npmjs.com/package/${d.name}`]));
  });
});
def('Search & Info', 'pypi', 'PyPI package info', 'pypi <package>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'pypi <package>');
  return api(ctx, 'PyPI', async () => {
    const d = await fetchJson(`https://pypi.org/pypi/${encodeURIComponent(ctx.args[0])}/json`);
    return reply(ctx, box(`PyPI · ${d.info.name}`, [`Version: ${d.info.version}`, (d.info.summary || '').slice(0, 300), d.info.package_url]));
  });
});
def('Search & Info', 'pokemon', 'Pokémon info', 'pokemon <name>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'pokemon pikachu');
  return api(ctx, 'Pokédex data', async () => {
    const d = await fetchJson(`https://pokeapi.co/api/v2/pokemon/${encodeURIComponent(ctx.args[0].toLowerCase())}`);
    const caption = box(d.name, [
      `Type: ${d.types.map(t => t.type.name).join(', ')}`, `Height: ${d.height / 10} m`, `Weight: ${d.weight / 10} kg`,
      `Abilities: ${d.abilities.map(a => a.ability.name).join(', ')}`,
    ]);
    const img = d.sprites?.other?.['official-artwork']?.front_default || d.sprites?.front_default;
    return img ? send(ctx, { image: { url: img }, caption }) : reply(ctx, caption);
  });
});
def('Search & Info', 'book', 'Search for a book', 'book <title>', ctx => {
  if (!ctx.argText) return usage(ctx, 'book <title>');
  return api(ctx, 'books', async () => {
    const d = await fetchJson(`https://openlibrary.org/search.json?title=${encodeURIComponent(ctx.argText)}&limit=3`);
    if (!d.docs?.length) throw new Error('not found');
    return reply(ctx, box('Books', d.docs.map(b => `${b.title} — ${b.author_name?.[0] || 'Unknown'} (${b.first_publish_year || '—'})`)));
  });
});
def('Search & Info', 'song', 'Search for a song', 'song <title or artist>', ctx => {
  if (!ctx.argText) return usage(ctx, 'song <title or artist>');
  return api(ctx, 'songs', async () => {
    const d = await fetchJson(`https://itunes.apple.com/search?term=${encodeURIComponent(ctx.argText)}&media=music&limit=3`);
    if (!d.results?.length) throw new Error('not found');
    return reply(ctx, box('Songs', d.results.map(s => `${s.trackName} — ${s.artistName} (${s.collectionName || ''})`)));
  });
});
def('Search & Info', 'recipe', 'Find a recipe', 'recipe <meal>', ctx => {
  if (!ctx.argText) return usage(ctx, 'recipe <meal>');
  return api(ctx, 'recipes', async () => {
    const d = await fetchJson(`https://www.themealdb.com/api/json/v1/1/search.php?s=${encodeURIComponent(ctx.argText)}`);
    const meal = d.meals?.[0];
    if (!meal) throw new Error('not found');
    const ingredients = [];
    for (let i = 1; i <= 20; i++) if (meal[`strIngredient${i}`]) ingredients.push(`${meal[`strIngredient${i}`]} ${meal[`strMeasure${i}`] || ''}`.trim());
    return reply(ctx, `🍳 ${meal.strMeal} (${meal.strArea})\n\nIngredients:\n${ingredients.join('\n')}\n\n${meal.strInstructions.slice(0, 1500)}`);
  });
});
def('Search & Info', 'news', 'Top tech headlines (Hacker News)', 'news', ctx => api(ctx, 'headlines', async () => {
  const ids = await fetchJson('https://hacker-news.firebaseio.com/v0/topstories.json');
  const items = await Promise.all(ids.slice(0, 5).map(id => fetchJson(`https://hacker-news.firebaseio.com/v0/item/${id}.json`)));
  return reply(ctx, box('Top Headlines', items.map((it, i) => `${i + 1}. ${it.title}`)));
}));
def('Search & Info', 'earthquake', 'Latest strong earthquakes', 'earthquake', ctx => api(ctx, 'earthquake data', async () => {
  const d = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson');
  const lines = d.features.slice(0, 5).map(f => `M${f.properties.mag} — ${f.properties.place}`);
  return reply(ctx, box('Earthquakes (24h, M4.5+)', lines.length ? lines : ['None reported.']));
}));
def('Search & Info', 'bible', 'Bible verse', 'bible [John 3:16]', ctx => api(ctx, 'the verse', async () => {
  const ref = ctx.argText || 'John 3:16';
  const d = await fetchJson(`https://bible-api.com/${encodeURIComponent(ref)}`);
  return reply(ctx, `📖 ${d.reference}\n${d.text.trim()}`);
}));
def('Search & Info', 'quran', 'Random Qur\'an verse (English)', 'quran', ctx => api(ctx, 'the verse', async () => {
  const d = await fetchJson('https://api.alquran.cloud/v1/ayah/random/en.asad');
  return reply(ctx, `📖 ${d.data.surah.englishName} ${d.data.numberInSurah}\n${d.data.text}`);
}));
def('Search & Info', 'ipinfo', 'IP address info', 'ipinfo <ip>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'ipinfo <ip>');
  return api(ctx, 'IP info', async () => {
    const d = await fetchJson(`https://ipapi.co/${encodeURIComponent(ctx.args[0])}/json/`);
    if (d.error) throw new Error('bad ip');
    return reply(ctx, box(`IP · ${d.ip}`, [`Country: ${d.country_name}`, `City: ${d.city}`, `Region: ${d.region}`, `ISP: ${d.org || '—'}`, `Timezone: ${d.timezone}`]));
  });
});
def('Search & Info', 'dns', 'DNS lookup', 'dns <domain> [type]', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'dns example.com [A|MX|TXT]');
  const type = (ctx.args[1] || 'A').toUpperCase();
  return api(ctx, 'DNS records', async () => {
    const d = await fetchJson(`https://dns.google/resolve?name=${encodeURIComponent(ctx.args[0])}&type=${encodeURIComponent(type)}`);
    const answers = (d.Answer || []).map(a => a.data);
    return reply(ctx, box(`DNS · ${ctx.args[0]} ${type}`, answers.length ? answers.slice(0, 10) : ['No records found.']));
  });
});
def('Search & Info', 'domaininfo', 'Domain registration info (RDAP)', 'domaininfo <domain>', ctx => {
  if (!ctx.args[0]) return usage(ctx, 'domaininfo <domain>');
  return api(ctx, 'domain info', async () => {
    const d = await fetchJson(`https://rdap.org/domain/${encodeURIComponent(ctx.args[0])}`);
    const events = Object.fromEntries((d.events || []).map(e => [e.eventAction, e.eventDate?.slice(0, 10)]));
    return reply(ctx, box(`Domain · ${d.ldhName}`, [
      `Status: ${(d.status || []).join(', ') || '—'}`,
      ...(events.registration ? [`Registered: ${events.registration}`] : []),
      ...(events.expiration ? [`Expires: ${events.expiration}`] : []),
    ]));
  });
});

// ---------- Converters ----------
const CONVERTERS = [
  // [name, from, to, convert]
  ['km2mi', 'km', 'miles', v => v * 0.621371], ['mi2km', 'miles', 'km', v => v * 1.60934],
  ['m2ft', 'm', 'ft', v => v * 3.28084], ['ft2m', 'ft', 'm', v => v * 0.3048],
  ['cm2in', 'cm', 'inches', v => v * 0.393701], ['in2cm', 'inches', 'cm', v => v * 2.54],
  ['kg2lb', 'kg', 'lb', v => v * 2.20462], ['lb2kg', 'lb', 'kg', v => v * 0.453592],
  ['g2oz', 'g', 'oz', v => v * 0.035274], ['oz2g', 'oz', 'g', v => v * 28.3495],
  ['l2gal', 'litres', 'gallons', v => v * 0.264172], ['gal2l', 'gallons', 'litres', v => v * 3.78541],
  ['c2f', '°C', '°F', v => v * 9 / 5 + 32], ['f2c', '°F', '°C', v => (v - 32) * 5 / 9],
  ['c2k', '°C', 'K', v => v + 273.15], ['k2c', 'K', '°C', v => v - 273.15],
  ['kmh2mph', 'km/h', 'mph', v => v * 0.621371], ['mph2kmh', 'mph', 'km/h', v => v * 1.60934],
  ['sec2min', 'seconds', 'minutes', v => v / 60], ['min2sec', 'minutes', 'seconds', v => v * 60],
  ['hour2min', 'hours', 'minutes', v => v * 60], ['day2hour', 'days', 'hours', v => v * 24],
  ['week2day', 'weeks', 'days', v => v * 7], ['year2day', 'years', 'days', v => v * 365.25],
  ['kb2mb', 'KB', 'MB', v => v / 1024], ['mb2gb', 'MB', 'GB', v => v / 1024],
  ['gb2mb', 'GB', 'MB', v => v * 1024], ['mb2kb', 'MB', 'KB', v => v * 1024],
  ['deg2rad', 'degrees', 'radians', v => v * Math.PI / 180], ['rad2deg', 'radians', 'degrees', v => v * 180 / Math.PI],
  ['acre2ha', 'acres', 'hectares', v => v * 0.404686], ['ha2acre', 'hectares', 'acres', v => v * 2.47105],
  ['sqm2sqft', 'm²', 'ft²', v => v * 10.7639], ['sqft2sqm', 'ft²', 'm²', v => v * 0.092903],
  ['ml2l', 'ml', 'litres', v => v / 1000], ['l2ml', 'litres', 'ml', v => v * 1000],
];
for (const [name, from, to, convert] of CONVERTERS) {
  def('Converters', name, `Convert ${from} to ${to}`, `${name} <value>`, ctx => {
    const v = Number(ctx.args[0]);
    if (!Number.isFinite(v)) return usage(ctx, `${name} <value>  e.g. ${name} 10`);
    return reply(ctx, `${fmtNum(v)} ${from} = ${fmtNum(convert(v))} ${to}`);
  });
}

// ---------- Math ----------
const UNARY_MATH = [
  ['sqrt', 'Square root', Math.sqrt], ['square', 'Square a number', v => v ** 2],
  ['cube', 'Cube a number', v => v ** 3], ['cbrt', 'Cube root', Math.cbrt],
  ['abs', 'Absolute value', Math.abs], ['round', 'Round to nearest integer', Math.round],
  ['floor', 'Round down', Math.floor], ['ceil', 'Round up', Math.ceil],
  ['log', 'Log base 10', Math.log10], ['ln', 'Natural log', Math.log],
  ['exp', 'e to the power of x', Math.exp],
  ['sin', 'Sine (degrees)', v => Math.sin(v * Math.PI / 180)],
  ['cos', 'Cosine (degrees)', v => Math.cos(v * Math.PI / 180)],
  ['tan', 'Tangent (degrees)', v => Math.tan(v * Math.PI / 180)],
  ['factorial', 'Factorial', v => { if (v < 0 || v > 170 || !Number.isInteger(v)) throw new Error('range'); let r = 1; for (let i = 2; i <= v; i++) r *= i; return r; }],
  ['double', 'Double a number', v => v * 2], ['half', 'Half a number', v => v / 2],
  ['reciprocal', 'Reciprocal (1/x)', v => 1 / v],
];
for (const [name, description, fn] of UNARY_MATH) {
  def('Math', name, description, `${name} <number>`, ctx => {
    const v = Number(ctx.args[0]);
    if (!Number.isFinite(v)) return usage(ctx, `${name} <number>`);
    try {
      const out = fn(v);
      if (!Number.isFinite(out)) throw new Error('range');
      return reply(ctx, `${name}(${fmtNum(v)}) = ${fmtNum(out)}`);
    } catch { return fail(ctx, `That value is out of range for ${name}.`); }
  });
}
function numbersArg(ctx) {
  const nums = (ctx.args || []).map(Number);
  return nums.length && nums.every(Number.isFinite) ? nums : null;
}
def('Math', 'sum', 'Add numbers', 'sum 1 2 3', ctx => {
  const n = numbersArg(ctx); if (!n) return usage(ctx, 'sum <numbers...>');
  return reply(ctx, `${n.join(' + ')} = ${fmtNum(n.reduce((a, b) => a + b, 0))}`);
});
def('Math', 'average', 'Average of numbers', 'average 10 20 30', ctx => {
  const n = numbersArg(ctx); if (!n) return usage(ctx, 'average <numbers...>');
  return reply(ctx, `Average: ${fmtNum(n.reduce((a, b) => a + b, 0) / n.length)}`);
}, ['avg', 'mean']);
def('Math', 'median', 'Median of numbers', 'median 1 3 9', ctx => {
  const n = numbersArg(ctx); if (!n) return usage(ctx, 'median <numbers...>');
  const s = [...n].sort((a, b) => a - b);
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  return reply(ctx, `Median: ${fmtNum(mid)}`);
});
def('Math', 'min', 'Smallest number', 'min 4 2 9', ctx => {
  const n = numbersArg(ctx); if (!n) return usage(ctx, 'min <numbers...>');
  return reply(ctx, `Min: ${fmtNum(Math.min(...n))}`);
});
def('Math', 'max', 'Largest number', 'max 4 2 9', ctx => {
  const n = numbersArg(ctx); if (!n) return usage(ctx, 'max <numbers...>');
  return reply(ctx, `Max: ${fmtNum(Math.max(...n))}`);
});
def('Math', 'percent', 'Percentage of a number', 'percent <pct> <number>', ctx => {
  const [pct, value] = ctx.args.map(Number);
  if (!Number.isFinite(pct) || !Number.isFinite(value)) return usage(ctx, 'percent 15 20000');
  return reply(ctx, `${fmtNum(pct)}% of ${fmtNum(value)} = ${fmtNum(pct / 100 * value)}`);
});
def('Math', 'gcd', 'Greatest common divisor', 'gcd 24 36', ctx => {
  const [a, b] = ctx.args.map(Number);
  if (!Number.isInteger(a) || !Number.isInteger(b)) return usage(ctx, 'gcd <a> <b>');
  let x = Math.abs(a); let y = Math.abs(b);
  while (y) { [x, y] = [y, x % y]; }
  return reply(ctx, `GCD(${a}, ${b}) = ${x}`);
});
def('Math', 'lcm', 'Least common multiple', 'lcm 4 6', ctx => {
  const [a, b] = ctx.args.map(Number);
  if (!Number.isInteger(a) || !Number.isInteger(b) || !a || !b) return usage(ctx, 'lcm <a> <b>');
  let x = Math.abs(a); let y = Math.abs(b);
  while (y) { [x, y] = [y, x % y]; }
  return reply(ctx, `LCM(${a}, ${b}) = ${Math.abs(a * b) / x}`);
});
def('Math', 'isprime', 'Check if a number is prime', 'isprime 97', ctx => {
  const n = Number(ctx.args[0]);
  if (!Number.isInteger(n)) return usage(ctx, 'isprime <number>');
  let prime = n >= 2;
  for (let i = 2; prime && i * i <= n; i++) if (n % i === 0) prime = false;
  return reply(ctx, prime ? `✅ ${n} is prime.` : `❌ ${n} is not prime.`);
}, ['prime']);
def('Math', 'fibonacci', 'First n Fibonacci numbers', 'fibonacci <n>', ctx => {
  const n = clamp(parseInt(ctx.args[0], 10) || 0, 1, 50);
  if (!ctx.args[0]) return usage(ctx, 'fibonacci <n>');
  const seq = [0, 1];
  while (seq.length < n) seq.push(seq[seq.length - 1] + seq[seq.length - 2]);
  return reply(ctx, seq.slice(0, n).join(', '));
}, ['fib']);
def('Math', 'areacircle', 'Area of a circle from radius', 'areacircle <radius>', ctx => {
  const r = Number(ctx.args[0]); if (!Number.isFinite(r)) return usage(ctx, 'areacircle <radius>');
  return reply(ctx, `Area = π × ${fmtNum(r)}² = ${fmtNum(Math.PI * r ** 2)}`);
});
def('Math', 'arearectangle', 'Area of a rectangle', 'arearectangle <length> <width>', ctx => {
  const [l, w] = ctx.args.map(Number);
  if (!Number.isFinite(l) || !Number.isFinite(w)) return usage(ctx, 'arearectangle <length> <width>');
  return reply(ctx, `Area = ${fmtNum(l)} × ${fmtNum(w)} = ${fmtNum(l * w)}`);
});
def('Math', 'areatriangle', 'Area of a triangle', 'areatriangle <base> <height>', ctx => {
  const [b, h] = ctx.args.map(Number);
  if (!Number.isFinite(b) || !Number.isFinite(h)) return usage(ctx, 'areatriangle <base> <height>');
  return reply(ctx, `Area = ½ × ${fmtNum(b)} × ${fmtNum(h)} = ${fmtNum(0.5 * b * h)}`);
});
def('Math', 'perimetercircle', 'Circumference of a circle', 'perimetercircle <radius>', ctx => {
  const r = Number(ctx.args[0]); if (!Number.isFinite(r)) return usage(ctx, 'perimetercircle <radius>');
  return reply(ctx, `Circumference = 2π × ${fmtNum(r)} = ${fmtNum(2 * Math.PI * r)}`);
}, ['circumference']);
def('Math', 'pythagoras', 'Hypotenuse from two sides', 'pythagoras <a> <b>', ctx => {
  const [a, b] = ctx.args.map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return usage(ctx, 'pythagoras <a> <b>');
  return reply(ctx, `Hypotenuse = √(${fmtNum(a)}² + ${fmtNum(b)}²) = ${fmtNum(Math.hypot(a, b))}`);
});
def('Math', 'power', 'Raise a number to a power', 'power <base> <exponent>', ctx => {
  const [a, b] = ctx.args.map(Number);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return usage(ctx, 'power 2 10');
  return reply(ctx, `${fmtNum(a)}^${fmtNum(b)} = ${fmtNum(a ** b)}`);
});

// ---------- Clocks (city timezones) ----------
const CLOCKS = [
  ['dar', 'Dar es Salaam', 'Africa/Dar_es_Salaam'], ['nairobi', 'Nairobi', 'Africa/Nairobi'],
  ['kampala', 'Kampala', 'Africa/Kampala'], ['kigali', 'Kigali', 'Africa/Kigali'],
  ['lagos', 'Lagos', 'Africa/Lagos'], ['accra', 'Accra', 'Africa/Accra'],
  ['cairo', 'Cairo', 'Africa/Cairo'], ['johannesburg', 'Johannesburg', 'Africa/Johannesburg'],
  ['london', 'London', 'Europe/London'], ['paris', 'Paris', 'Europe/Paris'],
  ['berlin', 'Berlin', 'Europe/Berlin'], ['madrid', 'Madrid', 'Europe/Madrid'],
  ['rome', 'Rome', 'Europe/Rome'], ['amsterdam', 'Amsterdam', 'Europe/Amsterdam'],
  ['moscow', 'Moscow', 'Europe/Moscow'], ['istanbul', 'Istanbul', 'Europe/Istanbul'],
  ['dubai', 'Dubai', 'Asia/Dubai'], ['karachi', 'Karachi', 'Asia/Karachi'],
  ['mumbai', 'Mumbai', 'Asia/Kolkata'], ['dhaka', 'Dhaka', 'Asia/Dhaka'],
  ['jakarta', 'Jakarta', 'Asia/Jakarta'], ['singapore', 'Singapore', 'Asia/Singapore'],
  ['beijing', 'Beijing', 'Asia/Shanghai'], ['tokyo', 'Tokyo', 'Asia/Tokyo'],
  ['seoul', 'Seoul', 'Asia/Seoul'], ['sydney', 'Sydney', 'Australia/Sydney'],
  ['newyork', 'New York', 'America/New_York'], ['chicago', 'Chicago', 'America/Chicago'],
  ['denver', 'Denver', 'America/Denver'], ['losangeles', 'Los Angeles', 'America/Los_Angeles'],
  ['toronto', 'Toronto', 'America/Toronto'], ['saopaulo', 'São Paulo', 'America/Sao_Paulo'],
  ['utc', 'UTC', 'UTC'],
];
for (const [slug, city, tz] of CLOCKS) {
  def('Clocks', `time${slug}`, `Current time in ${city}`, `time${slug}`, ctx =>
    reply(ctx, `🕐 ${city}: ${dateIn(tz)}`), [`${slug}time`]);
}
def('Clocks', 'worldclock', 'Time in major cities', 'worldclock', ctx => {
  const cities = [['Dar es Salaam', 'Africa/Dar_es_Salaam'], ['Nairobi', 'Africa/Nairobi'], ['London', 'Europe/London'], ['Dubai', 'Asia/Dubai'], ['New York', 'America/New_York'], ['Tokyo', 'Asia/Tokyo']];
  const fmt = tz => new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
  return reply(ctx, box('World Clock', cities.map(([c, tz]) => `${c}: ${fmt(tz)}`)));
});

// ---------- Owner ----------
def('Owner', 'broadcast', 'Send a message to all groups', 'broadcast <message>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return usage(ctx, 'broadcast <message>');
  if (typeof ctx.sock.groupFetchAllParticipating !== 'function') return fail(ctx, 'Group list is unavailable on this session.');
  const groups = Object.keys(await ctx.sock.groupFetchAllParticipating().catch(() => ({})));
  const limit = Number(setting(ctx, 'broadcastLimit', 50)) || 50;
  const targets = groups.slice(0, limit);
  if (!targets.length) return fail(ctx, 'This number is not in any group yet.');
  const results = await Promise.allSettled(targets.map(jid => sendWithButtons(ctx, jid, ctx.argText)));
  const sent = results.filter(r => r.status === 'fulfilled').length;
  return reply(ctx, `📢 Broadcast sent to ${sent}/${targets.length} group(s).`);
}, ['bc']);
def('Owner', 'broadcastto', 'Send a message to one number/chat', 'broadcastto <number> <message>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target, ...rest] = ctx.args;
  if (!target || !rest.length) return usage(ctx, 'broadcastto <number> <message>');
  try {
    await sendWithButtons(ctx, toJid(target), rest.join(' '));
    return reply(ctx, `✅ Sent to ${target}.`);
  } catch { return fail(ctx, 'Could not send to that number.'); }
});
def('Owner', 'restart', 'Restart the bot process', 'restart', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (setting(ctx, 'allowRestart') === false) return fail(ctx, 'Restart is disabled in settings (allow_restart).');
  await reply(ctx, '♻️ Restarting…');
  if (typeof ctx.restart === 'function') return ctx.restart();
  setTimeout(() => process.exit(0), 500);
});
def('Owner', 'setprefix', 'Change the command prefix', 'setprefix <prefix>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const next = (ctx.args[0] || '').trim();
  if (!next || next.length > 3 || /[a-z0-9\s]/i.test(next)) return usage(ctx, 'setprefix .  (1-3 symbols, e.g. . ! # /)');
  await saveOwnSetting(ctx, 'prefix', next);
  ctx.prefix = next;
  return reply(ctx, `✅ Prefix changed to ${next}\nTry ${next}menu`);
});
def('Owner', 'setbotname', 'Change your bot name (this number)', 'setbotname <name>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return reply(ctx, `Bot name: ${botName(ctx)}\nUsage: ${prefixOf(ctx)}setbotname <name>`);
  const name = ctx.argText.slice(0, 40);
  if (ctx.session?.id) {
    const all = { ...(setting(ctx, 'sessionBranding', {}) || {}) };
    all[ctx.session.id] = { ...(all[ctx.session.id] || {}), bot_name: name };
    await saveSetting(ctx, 'session_branding', all);
  } else {
    await saveSetting(ctx, 'bot_name', name);
  }
  ctx.sock.updateProfileName?.(name).catch(() => {});
  return reply(ctx, `✅ Bot name changed to ${name} for this number.`);
});
def('Owner', 'resetbotname', 'Reset bot name to XBOT (this number)', 'resetbotname', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (ctx.session?.id) {
    const all = { ...(setting(ctx, 'sessionBranding', {}) || {}) };
    if (all[ctx.session.id]) delete all[ctx.session.id].bot_name;
    await saveSetting(ctx, 'session_branding', all);
  } else {
    await saveSetting(ctx, 'bot_name', 'XBOT');
  }
  ctx.sock.updateProfileName?.('XBOT').catch(() => {});
  return reply(ctx, '✅ Bot name reset to XBOT.');
});
def('Owner', 'setbotimage', 'Set bot menu/profile image from a quoted image (this number)', 'setbotimage (quote an image)', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send .setbotimage');
  if (!buf) return;
  try {
    const sharp = (await import('sharp')).default;
    const webp = await sharp(buf).resize(512, 512, { fit: 'cover' }).webp({ quality: 82 }).toBuffer();
    if (ctx.session?.id) {
      const all = { ...(setting(ctx, 'sessionBranding', {}) || {}) };
      all[ctx.session.id] = { ...(all[ctx.session.id] || {}), menu_image_b64: webp.toString('base64') };
      await saveSetting(ctx, 'session_branding', all);
    } else {
      await saveSetting(ctx, 'menu_image_b64', webp.toString('base64'));
    }
    await ctx.sock.updateProfilePicture?.(ctx.sock.user.id, webp).catch(() => {});
    return reply(ctx, '✅ Bot image updated for this number (menu + profile).');
  } catch { return fail(ctx, 'Could not set that image. Try another image.'); }
});
def('Owner', 'botimage', 'Show current bot menu image', 'botimage', async ctx => {
  const img = menuImage(ctx);
  if (!img) return fail(ctx, 'No bot image set.');
  return send(ctx, { image: img, caption: `${botName(ctx)} image` });
});
def('Owner', 'resetbotimage', 'Reset bot image to default XBOT (this number)', 'resetbotimage', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (ctx.session?.id) {
    const all = { ...(setting(ctx, 'sessionBranding', {}) || {}) };
    if (all[ctx.session.id]) delete all[ctx.session.id].menu_image_b64;
    await saveSetting(ctx, 'session_branding', all);
  } else {
    await saveSetting(ctx, 'menu_image_b64', null);
  }
  return reply(ctx, '✅ Bot image reset to default XBOT.');
});
// Call auto-answer media/schedule (owner, this number). Song/video are
// stored base64 in Supabase session_call_answer; played INSIDE the call.
async function saveCallAnswer(ctx, patch) {
  if (ctx.session?.id) {
    const all = { ...(setting(ctx, 'sessionCallAnswer', {}) || {}) };
    all[ctx.session.id] = { ...(all[ctx.session.id] || {}), ...patch };
    await saveSetting(ctx, 'session_call_answer', all);
  } else {
    await saveSetting(ctx, 'call_answer', { ...(setting(ctx, 'callAnswer', {}) || {}), ...patch });
  }
}
const callCfgOf = ctx => callAnswerConfig(ctx.settings || {}, ctx.session?.id);
def('Automation', 'setcallsong', 'Set song/voice played inside answered calls (quote audio)', 'setcallsong (quote an audio/voice note)', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (['default', 'reset'].includes((ctx.args[0] || '').toLowerCase())) {
    await saveCallAnswer(ctx, { song_b64: null, song_mime: null, song_ptt: false });
    return reply(ctx, '✅ Call song reset to the default song.');
  }
  const picked = pickReplyMedia(ctx.msg?.message, ['audioMessage']);
  const buf = await quotedBuffer(ctx, ['audioMessage'], 'Quote a song or voice note, then send .setcallsong');
  if (!buf) return;
  if (buf.length > 8 * 1024 * 1024) return fail(ctx, 'That audio is too big (max 8 MB). Send a shorter song/voice.');
  const media = picked?.media?.data || {};
  await saveCallAnswer(ctx, {
    song_b64: buf.toString('base64'),
    song_mime: media.mimetype || 'audio/mpeg',
    song_ptt: Boolean(media.ptt),
  });
  return reply(ctx, `✅ Call song saved (${Math.round(buf.length / 1024)} KB). Turn on with ${prefixOf(ctx)}callanswer on — callers will hear it inside the call.`);
});
def('Automation', 'setcallvideo', 'Set video shown inside answered video calls (quote video)', 'setcallvideo (quote a video)', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (['default', 'reset'].includes((ctx.args[0] || '').toLowerCase())) {
    await saveCallAnswer(ctx, { video_b64: null, video_mime: null });
    return reply(ctx, '✅ Call video reset to the default dancing-cat video.');
  }
  const picked = pickReplyMedia(ctx.msg?.message, ['videoMessage']);
  const buf = await quotedBuffer(ctx, ['videoMessage'], 'Quote a video, then send .setcallvideo');
  if (!buf) return;
  if (buf.length > 8 * 1024 * 1024) return fail(ctx, 'That video is too big (max 8 MB). Send a shorter video.');
  await saveCallAnswer(ctx, {
    video_b64: buf.toString('base64'),
    video_mime: picked?.media?.data?.mimetype || 'video/mp4',
  });
  return reply(ctx, `✅ Call video saved (${Math.round(buf.length / 1024)} KB). Video callers will see it inside the call.`);
});
def('Automation', 'setcalltext', 'Set away text sent when a call cannot be answered with media', 'setcalltext <text>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return reply(ctx, `Call away text: ${callCfgOf(ctx).text || '(default)'}\nUsage: ${prefixOf(ctx)}setcalltext Samahani, tuko nje ya kazi sasa.`);
  await saveCallAnswer(ctx, { text: ctx.argText.slice(0, 500) });
  return reply(ctx, '✅ Call away text saved.');
});
def('Automation', 'calltime', 'When call-answer works: always, night, or HH-HH', 'calltime always|night|22-6', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const cfg = callCfgOf(ctx);
  const wanted = parseCallTime(ctx.args[0]);
  if (!wanted) {
    return reply(ctx, treeBox('📞 CALL ANSWER', [
      `𖣘 ➤ Status: ${sessionToggle(ctx.settings, ctx.session?.id, 'callanswer') ? 'ON' : 'OFF'} (${prefixOf(ctx)}callanswer on|off)`,
      `𖣘 ➤ Time: ${cfg.time || 'always'}`,
      `𖣘 ➤ Song: ${cfg.song_default ? 'default song ✅ (quote audio + .setcallsong to change)' : 'your song saved ✅'}`,
      `𖣘 ➤ Video: ${cfg.video_default ? 'default dancing cat ✅ (quote video + .setcallvideo to change)' : 'your video saved ✅'}`,
      '',
      `𖣘 ➤ ${prefixOf(ctx)}calltime always`,
      `𖣘 ➤ ${prefixOf(ctx)}calltime night (21:00-06:00)`,
      `𖣘 ➤ ${prefixOf(ctx)}calltime 22-6`,
    ]));
  }
  await saveCallAnswer(ctx, { time: wanted });
  return reply(ctx, `✅ Call-answer time: ${wanted === 'night' ? 'night (21:00-06:00)' : wanted}.`);
});
def('Automation', 'modaction', 'Moderation action for violations: warn/delete/kick (bot owner only)', 'modaction warn|delete|kick', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const wanted = (ctx.args[0] || '').toLowerCase();
  const current = ctx.session?.id
    ? (setting(ctx, 'sessionModerationAction', {}) || {})[ctx.session.id] || 'warn'
    : setting(ctx, 'moderationAction', 'warn');
  if (!['warn', 'delete', 'kick'].includes(wanted)) {
    return reply(ctx, `Moderation action: ${current}\n𖣘 ➤ warn — delete + warn, auto-kick at warn limit\n𖣘 ➤ delete — delete only\n𖣘 ➤ kick — delete + kick immediately\nUsage: ${prefixOf(ctx)}modaction warn|delete|kick`);
  }
  if (ctx.session?.id) {
    const all = { ...(setting(ctx, 'sessionModerationAction', {}) || {}) };
    all[ctx.session.id] = wanted;
    await saveSetting(ctx, 'session_moderation_action', all);
  } else {
    await saveSetting(ctx, 'moderation_action', wanted);
  }
  return reply(ctx, `✅ Moderation action: ${wanted} for this bot.`);
});
def('Owner', 'settings', 'Show current settings (secrets hidden)', 'settings', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const sid = ctx.session?.id;
  const mine = sid ? {
    ...((ctx.settings || {}).session_settings?.[sid] || {}),
    toggles: (ctx.settings || {}).session_toggles?.[sid] || {},
    branding: { ...((ctx.settings || {}).session_branding?.[sid] || {}), menu_image_b64: undefined },
    call_answer: { time: (ctx.settings || {}).session_call_answer?.[sid]?.time || 'always' },
  } : (ctx.settings || {});
  const lines = Object.entries(mine)
    .filter(([k]) => !/(key|token|secret|password|b64)/i.test(k))
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : v}`);
  return reply(ctx, box('Settings', lines.length ? lines : ['No settings loaded. Defaults are in use.']));
});
def('Owner', 'stats', 'Bot statistics', 'stats', async ctx => {
  if (!(await requireOwner(ctx))) return;
  let groups = '—';
  if (typeof ctx.sock.groupFetchAllParticipating === 'function') {
    groups = Object.keys(await ctx.sock.groupFetchAllParticipating().catch(() => ({}))).length;
  }
  const mem = Math.round(process.memoryUsage().rss / 1048576);
  return reply(ctx, box('Stats', [
    `Uptime: ${uptimeText()}`, `Commands: ${countCommands()}`, `Groups: ${groups}`,
    `Memory: ${mem} MB`, `Number: ${ctx.session?.number || userPart(ctx.sock?.user?.id) || 'unknown'}`,
  ]));
});
def('Owner', 'groups', 'List groups this number is in', 'groups', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (typeof ctx.sock.groupFetchAllParticipating !== 'function') return fail(ctx, 'Group list is unavailable on this session.');
  const groups = Object.values(await ctx.sock.groupFetchAllParticipating().catch(() => ({})));
  if (!groups.length) return reply(ctx, 'This number is not in any group yet.');
  return reply(ctx, box(`Groups (${groups.length})`, groups.slice(0, 30).map(g => `${g.subject} (${g.participants?.length ?? '—'})`)));
});
def('Owner', 'chats', 'Count groups/chats for broadcast', 'chats', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (typeof ctx.sock.groupFetchAllParticipating !== 'function') return fail(ctx, 'Chat list is unavailable on this session.');
  const groups = Object.keys(await ctx.sock.groupFetchAllParticipating().catch(() => ({})));
  return reply(ctx, `Groups reachable for broadcast: ${groups.length}`);
});
def('Owner', 'block', 'Block a number', 'block <number>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'block <number>');
  try { await ctx.sock.updateBlockStatus(target, 'block'); return reply(ctx, `🚫 Blocked ${userPart(target)}.`); }
  catch { return fail(ctx, 'Could not block that number.'); }
});
def('Owner', 'unblock', 'Unblock a number', 'unblock <number>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'unblock <number>');
  try { await ctx.sock.updateBlockStatus(target, 'unblock'); return reply(ctx, `✅ Unblocked ${userPart(target)}.`); }
  catch { return fail(ctx, 'Could not unblock that number.'); }
});
def('Owner', 'ban', 'Ban a user from using the bot', 'ban @user', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'ban @user');
  const banned = [...new Set([...(ownSetting(ctx, 'banned_numbers', []) || []), userPart(target)])];
  await saveOwnSetting(ctx, 'banned_numbers', banned);
  return reply(ctx, `🚫 @${userPart(target)} is banned from ${botName(ctx)}.`, { mentions: [target] });
});
def('Owner', 'unban', 'Unban a user', 'unban @user', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'unban @user');
  const banned = (ownSetting(ctx, 'banned_numbers', []) || []).filter(n => userPart(n) !== userPart(target));
  await saveOwnSetting(ctx, 'banned_numbers', banned);
  return reply(ctx, `✅ @${userPart(target)} is unbanned.`, { mentions: [target] });
});
def('Owner', 'banlist', 'List banned users', 'banlist', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const banned = ownSetting(ctx, 'banned_numbers', []) || [];
  return reply(ctx, banned.length ? box('Banned', banned.map(n => `+${userPart(n)}`)) : 'No banned users.');
});
def('Owner', 'addowner', 'Add an owner number', 'addowner <number>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'addowner <number>');
  const owners = [...new Set([...(ownSetting(ctx, 'owner_numbers', []) || []), userPart(target)])];
  await saveOwnSetting(ctx, 'owner_numbers', owners);
  return reply(ctx, `✅ +${userPart(target)} is now an owner.`);
});
def('Owner', 'delowner', 'Remove an owner number', 'delowner <number>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const [target] = targetsOf(ctx);
  if (!target) return usage(ctx, 'delowner <number>');
  const owners = (ownSetting(ctx, 'owner_numbers', []) || []).filter(n => userPart(n) !== userPart(target));
  await saveOwnSetting(ctx, 'owner_numbers', owners);
  return reply(ctx, `✅ +${userPart(target)} removed from owners.`);
});
def('Owner', 'setbio', 'Set the bot profile bio/status', 'setbio <text>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return usage(ctx, 'setbio <text>');
  try { await ctx.sock.updateProfileStatus(ctx.argText); return reply(ctx, '✅ Bio updated.'); }
  catch { return fail(ctx, 'Could not update the bio.'); }
});
def('Owner', 'setname', 'Set the bot profile name', 'setname <name>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return usage(ctx, 'setname <name>');
  try { await ctx.sock.updateProfileName(ctx.argText); return reply(ctx, '✅ Profile name updated.'); }
  catch { return fail(ctx, 'Could not update the profile name.'); }
});
def('Owner', 'setpp', 'Set bot profile picture from a quoted image', 'setpp (quote an image)', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send this command.');
  if (!buf) return;
  try { await ctx.sock.updateProfilePicture(ctx.sock.user.id, buf); return reply(ctx, '✅ Profile picture updated.'); }
  catch { return fail(ctx, 'Could not update the profile picture.'); }
});
def('Owner', 'removepp', 'Remove the bot profile picture', 'removepp', async ctx => {
  if (!(await requireOwner(ctx))) return;
  try { await ctx.sock.removeProfilePicture(ctx.sock.user.id); return reply(ctx, '✅ Profile picture removed.'); }
  catch { return fail(ctx, 'Could not remove the profile picture.'); }
});
def('Owner', 'mode', 'Public mode (everyone) or private mode (owner only)', 'mode public|private', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const wanted = (ctx.args[0] || '').toLowerCase();
  const mode = wanted === 'self' ? 'private' : wanted;
  if (!['public', 'private'].includes(mode)) {
    const current = ownSetting(ctx, 'mode', 'public') === 'self' ? 'private' : ownSetting(ctx, 'mode', 'public');
    return reply(ctx, `Mode: ${current}\nUsage: ${prefixOf(ctx)}mode public|private`);
  }
  await saveOwnSetting(ctx, 'mode', mode);
  return reply(ctx, `✅ Mode: ${mode}${mode === 'private' ? ' (only owner commands work)' : ' (everyone can use the bot)'}`);
});
def('Owner', 'antidelete', 'Deleted messages resent to owner number on/off (default ON)', 'antidelete on|off', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const arg = (ctx.args[0] || '').toLowerCase();
  const on = sessionToggle(ctx.settings, ctx.session?.id, 'antidelete');
  if (!['on', 'off'].includes(arg)) return reply(ctx, `Antidelete: ${on ? 'ON' : 'OFF'}\nDeleted message/video/image/audio/document/status is resent to the paired number.\nUsage: ${prefixOf(ctx)}antidelete on|off`);
  await saveSessionToggle(ctx, 'antidelete', arg === 'on');
  return reply(ctx, `✅ Antidelete: ${arg.toUpperCase()}`);
});
def('Owner', 'buttons', 'Buttons under every reply on/off (default OFF)', 'buttons on|off', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const arg = (ctx.args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(arg)) return reply(ctx, `Buttons: ${buttonsEnabled(ctx) ? 'ON' : 'OFF'}\nUsage: ${prefixOf(ctx)}buttons on|off`);
  await saveOwnSetting(ctx, 'buttons_enabled', arg === 'on');
  return reply(ctx, `✅ Buttons: ${arg.toUpperCase()}`);
});
def('Owner', 'autoread', 'Auto-read incoming messages on/off', 'autoread on|off', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const arg = (ctx.args[0] || '').toLowerCase();
  if (!['on', 'off'].includes(arg)) return reply(ctx, `Auto-read: ${sessionToggle(ctx.settings, ctx.session?.id, 'autoread') ? 'ON' : 'OFF'}\nUsage: ${prefixOf(ctx)}autoread on|off`);
  await saveSessionToggle(ctx, 'autoread', arg === 'on');
  return reply(ctx, `✅ Auto-read: ${arg.toUpperCase()}`);
});
def('Owner', 'clearwarnings', 'Clear all warnings in this group', 'clearwarnings', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const warnings = { ...(setting(ctx, 'warnings', {}) || {}) };
  const warnPrefix = ctx.session?.id ? `${ctx.session.id}:${ctx.jid}:` : `${ctx.jid}:`;
  for (const key of Object.keys(warnings)) if (key.startsWith(warnPrefix)) delete warnings[key];
  await saveSetting(ctx, 'warnings', warnings);
  return reply(ctx, '✅ All warnings cleared for this chat.');
});
def('Owner', 'backup', 'Send settings as JSON (secrets hidden)', 'backup', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const sid = ctx.session?.id;
  const safe = sid ? {
    session_settings: (ctx.settings || {}).session_settings?.[sid] || {},
    session_toggles: (ctx.settings || {}).session_toggles?.[sid] || {},
    session_branding: { ...((ctx.settings || {}).session_branding?.[sid] || {}), menu_image_b64: undefined },
  } : Object.fromEntries(Object.entries(ctx.settings || {}).filter(([k]) => !/(key|token|secret|password)/i.test(k)));
  return reply(ctx, `Settings backup:\n${JSON.stringify(safe, null, 2).slice(0, 3500)}`);
});

// ---------- Automation: anti + auto features ----------
// Group toggles are per-group, session toggles per connected number.
// All persist in Supabase xbot_settings. Defaults OFF except antidelete.
const onOffArg = ctx => {
  const arg = (ctx.args[0] || '').toLowerCase();
  return ['on', 'off'].includes(arg) ? arg === 'on' : null;
};
for (const f of GROUP_FEATURES) {
  if (['welcome', 'goodbye', 'antilink'].includes(f.name)) continue; // already in Group
  def('Automation', f.name, `${f.desc} (this group)`, `${f.name} on|off`, async ctx => {
    if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
    const value = onOffArg(ctx);
    if (value === null) {
      return reply(ctx, `${f.label}: ${groupToggle(ctx.settings, f.name, ctx.jid, ctx.session?.id) ? 'ON' : 'OFF'}\n${f.desc}.\nUsage: ${prefixOf(ctx)}${f.name} on|off`);
    }
    await setGroupToggle(ctx, f.name, value);
    return reply(ctx, `✅ ${f.label}: ${value ? 'ON' : 'OFF'} for this group.`);
  });
}
async function saveSessionToggle(ctx, name, value) {
  const sid = ctx.session?.id;
  if (sid) {
    const all = { ...(setting(ctx, 'sessionToggles', {}) || {}) };
    all[sid] = { ...(all[sid] || {}), [name]: value };
    await saveSetting(ctx, 'session_toggles', all);
  } else {
    await saveSetting(ctx, name, value);
  }
}
for (const f of SESSION_FEATURES) {
  if (['antidelete', 'autoread'].includes(f.name)) continue; // already in Owner
  def('Automation', f.name, `${f.desc} (this number)`, `${f.name} on|off`, async ctx => {
    if (!(await requireOwner(ctx))) return;
    const value = onOffArg(ctx);
    if (value === null) {
      return reply(ctx, `${f.label}: ${sessionToggle(ctx.settings, ctx.session?.id, f.name) ? 'ON' : 'OFF'}\n${f.desc}.\nUsage: ${prefixOf(ctx)}${f.name} on|off`);
    }
    await saveSessionToggle(ctx, f.name, value);
    if (f.name === 'autopresence' && value) ctx.sock.sendPresenceUpdate?.('available').catch(() => {});
    if (f.name === 'autobio' && value) {
      const tpl = ownSetting(ctx, 'auto_bio_text', 'XBOT • Online • {date}');
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: setting(ctx, 'timezone'), day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date());
      ctx.sock.updateProfileStatus?.(tpl.replaceAll('{date}', date).slice(0, 139)).catch(() => {});
    }
    return reply(ctx, `✅ ${f.label}: ${value ? 'ON' : 'OFF'} for this number.`);
  });
}
def('Automation', 'antifeatures', 'Show anti features status for this group', 'antifeatures', async ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const p = prefixOf(ctx);
  const rows = GROUP_FEATURES.filter(f => f.name.startsWith('anti'))
    .map(f => `𖣘 ➤ ${p}${f.name} — ${groupToggle(ctx.settings, f.name, ctx.jid, ctx.session?.id) ? 'ON' : 'OFF'}`);
  return reply(ctx, treeBox('🛡️ ANTI FEATURES', rows));
});
def('Automation', 'autofeatures', 'Show auto features status for this number/group', 'autofeatures', async ctx => {
  const p = prefixOf(ctx);
  const rows = [
    ...SESSION_FEATURES.map(f => `𖣘 ➤ ${p}${f.name} — ${sessionToggle(ctx.settings, ctx.session?.id, f.name) ? 'ON' : 'OFF'}`),
    ...(isGroup(ctx) ? GROUP_FEATURES.filter(f => !f.name.startsWith('anti'))
      .map(f => `𖣘 ➤ ${p}${f.name} — ${groupToggle(ctx.settings, f.name, ctx.jid, ctx.session?.id) ? 'ON' : 'OFF'}`) : []),
  ];
  return reply(ctx, treeBox('🤖 AUTO FEATURES', rows));
});
const badWordsOf = ctx => (Array.isArray(ownSetting(ctx, 'bad_words')) && ownSetting(ctx, 'bad_words').length
  ? ownSetting(ctx, 'bad_words') : DEFAULT_BAD_WORDS);
def('Automation', 'badwords', 'List banned words for anti-bad-word', 'badwords', ctx =>
  reply(ctx, treeBox('🚫 BAD WORDS', badWordsOf(ctx).map(w => `𖣘 ➤ ${w}`))));
def('Automation', 'addbadword', 'Add a banned word', 'addbadword <word>', async ctx => {
  if (isGroup(ctx) ? !(await requireAdmin(ctx, { botAdmin: false })) : !(await requireOwner(ctx))) return;
  const word = ctx.argText.toLowerCase().trim();
  if (!word) return usage(ctx, 'addbadword <word>');
  const words = [...new Set([...badWordsOf(ctx), word])];
  await saveOwnSetting(ctx, 'bad_words', words);
  return reply(ctx, `✅ Banned word added: ${word}`);
});
def('Automation', 'delbadword', 'Remove a banned word', 'delbadword <word>', async ctx => {
  if (isGroup(ctx) ? !(await requireAdmin(ctx, { botAdmin: false })) : !(await requireOwner(ctx))) return;
  const word = ctx.argText.toLowerCase().trim();
  if (!word) return usage(ctx, 'delbadword <word>');
  await saveOwnSetting(ctx, 'bad_words', badWordsOf(ctx).filter(w => w !== word));
  return reply(ctx, `✅ Banned word removed: ${word}`);
});
def('Automation', 'clearbadwords', 'Clear all banned words', 'clearbadwords', async ctx => {
  if (!(await requireOwner(ctx))) return;
  await saveOwnSetting(ctx, 'bad_words', []);
  return reply(ctx, '✅ Banned words cleared. Defaults return when the list is empty.');
});
def('Automation', 'warnlimit', 'Show or set warnings before auto-kick', 'warnlimit [number]', async ctx => {
  const n = Number(ctx.args[0]);
  if (!ctx.args[0]) return reply(ctx, `Warn limit: ${Number(ownSetting(ctx, 'warn_limit', 3)) || 3} warnings = auto-kick.\nUsage: ${prefixOf(ctx)}warnlimit <number>`);
  if (isGroup(ctx) ? !(await requireAdmin(ctx, { botAdmin: false })) : !(await requireOwner(ctx))) return;
  if (!Number.isInteger(n) || n < 1 || n > 10) return usage(ctx, 'warnlimit <1-10>');
  await saveOwnSetting(ctx, 'warn_limit', n);
  return reply(ctx, `✅ Warn limit: ${n} warnings = auto-kick.`);
});
def('Automation', 'warnlist', 'List warned members in this group', 'warnlist', async ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const warnings = setting(ctx, 'warnings', {}) || {};
  const warnPrefix = ctx.session?.id ? `${ctx.session.id}:${ctx.jid}:` : `${ctx.jid}:`;
  const rows = Object.entries(warnings)
    .filter(([k]) => k.startsWith(warnPrefix))
    .map(([k, v]) => `𖣘 ➤ @${userPart(k.slice(warnPrefix.length))} — ${v} warning(s)`);
  return reply(ctx, rows.length ? treeBox('⚠️ WARNED MEMBERS', rows) : 'No warned members in this group.');
});
for (const [name, key, label] of [['setwelcome', 'group_welcome_text', 'Welcome'], ['setgoodbye', 'group_goodbye_text', 'Goodbye']]) {
  def('Automation', name, `Set custom ${label.toLowerCase()} message ({user} {group})`, `${name} <text>`, async ctx => {
    if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
    if (!ctx.argText) {
      const current = groupSettingOf(ctx.settings || {}, ctx.session?.id, key, ctx.jid);
      return reply(ctx, `${label} message: ${current || '(default)'}\nUsage: ${prefixOf(ctx)}${name} Welcome {user} to {group}!`);
    }
    await saveSetting(ctx, key, withGroupSetting(ctx.settings || {}, ctx.session?.id, key, ctx.jid, ctx.argText.slice(0, 500)));
    return reply(ctx, `✅ ${label} message saved.`);
  });
}
for (const [name, key, label, defVal] of [
  ['floodlimit', 'flood_limit', 'Flood limit (messages per 10s)', 8],
  ['spamlimit', 'spam_limit', 'Spam limit (same message repeats)', 3],
  ['taglimit', 'tag_limit', 'Tag limit (mentions per message)', 5],
]) {
  def('Automation', name, `Show or set ${label.toLowerCase()}`, `${name} [number]`, async ctx => {
    const n = Number(ctx.args[0]);
    if (!ctx.args[0]) return reply(ctx, `${label}: ${Number(ownSetting(ctx, key, defVal)) || defVal}\nUsage: ${prefixOf(ctx)}${name} <number>`);
    if (isGroup(ctx) ? !(await requireAdmin(ctx, { botAdmin: false })) : !(await requireOwner(ctx))) return;
    if (!Number.isInteger(n) || n < 2 || n > 100) return usage(ctx, `${name} <2-100>`);
    await saveOwnSetting(ctx, key, n);
    return reply(ctx, `✅ ${label}: ${n}`);
  });
}
def('Automation', 'reactemoji', 'Show or set auto-react emoji', 'reactemoji [emoji]', async ctx => {
  if (!ctx.argText) return reply(ctx, `Auto-react emoji: ${ownSetting(ctx, 'autoreact_emoji', '❤️')}\nUsage: ${prefixOf(ctx)}reactemoji 🔥`);
  if (!(await requireOwner(ctx))) return;
  await saveOwnSetting(ctx, 'autoreact_emoji', ctx.argText.slice(0, 8));
  return reply(ctx, `✅ Auto-react emoji: ${ctx.argText.slice(0, 8)}`);
});
def('Automation', 'setaway', 'Set away text for anti-private / auto-reply', 'setaway <text>', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (!ctx.argText) return reply(ctx, `Away text: ${ownSetting(ctx, 'away_text', '(default)')}\nUsage: ${prefixOf(ctx)}setaway <text>`);
  await saveOwnSetting(ctx, 'away_text', ctx.argText.slice(0, 500));
  return reply(ctx, '✅ Away text saved.');
});
// Scheduled messages + reminders (Supabase, survive restart/service move)
async function addJob(ctx, key, label) {
  const parsed = parseWhen(ctx.argText);
  if (!parsed || !parsed.rest) return usage(ctx, `${key === 'reminders' ? 'remind' : 'schedule'} 10m <text>  or  ${key === 'reminders' ? 'remind' : 'schedule'} 18:30 <text>`);
  const jobs = [...(setting(ctx, key, []) || [])];
  if (jobs.filter(j => j.jid === ctx.jid && (!ctx.session?.id || j.session_id === ctx.session.id)).length >= 20) return fail(ctx, 'Too many pending items for this chat (max 20).');
  const job = {
    id: `job_${crypto.randomBytes(6).toString('hex')}`,
    session_id: ctx.session?.id || null, jid: ctx.jid, text: parsed.rest.slice(0, 1000),
    at: parsed.at, created_by: ctx.sender, created_at: new Date().toISOString(),
  };
  jobs.push(job);
  await saveSetting(ctx, key, jobs);
  const when = new Date(parsed.at).toLocaleString('en-GB', { timeZone: setting(ctx, 'timezone') });
  return reply(ctx, `✅ ${label} set for ${when}.\nID: ${job.id}`);
}
def('Automation', 'schedule', 'Schedule a message to this chat', 'schedule 10m|18:30 <text>', ctx => addJob(ctx, 'scheduled_messages', 'Scheduled message'));
def('Automation', 'remind', 'Set a reminder in this chat', 'remind 10m|18:30 <text>', ctx => addJob(ctx, 'reminders', 'Reminder'));
for (const [name, key, label] of [['schedules', 'scheduled_messages', 'Scheduled'], ['reminders', 'reminders', 'Reminders']]) {
  def('Automation', name, `List pending ${label.toLowerCase()} for this chat`, name, ctx => {
    const jobs = (setting(ctx, key, []) || []).filter(j => j.jid === ctx.jid && (!ctx.session?.id || j.session_id === ctx.session.id));
    if (!jobs.length) return reply(ctx, `No pending ${label.toLowerCase()} in this chat.`);
    const rows = jobs.map(j => `𖣘 ➤ ${new Date(j.at).toLocaleString('en-GB', { timeZone: setting(ctx, 'timezone') })} — ${j.text}\n     ${j.id}`);
    return reply(ctx, treeBox(`🕐 ${label.toUpperCase()}`, rows));
  });
}
for (const [name, key, label] of [['unschedule', 'scheduled_messages', 'Scheduled message'], ['cancelreminder', 'reminders', 'Reminder']]) {
  def('Automation', name, `Cancel a ${label.toLowerCase()} by ID`, `${name} <id>`, async ctx => {
    const id = (ctx.args[0] || '').trim();
    if (!id) return usage(ctx, `${name} <id>`);
    const jobs = setting(ctx, key, []) || [];
    const next = jobs.filter(j => !(j.id === id && (!ctx.session?.id || j.session_id === ctx.session.id) && (j.jid === ctx.jid || isOwner(ctx))));
    if (next.length === jobs.length) return fail(ctx, 'No such item in this chat.');
    await saveSetting(ctx, key, next);
    return reply(ctx, `✅ ${label} cancelled.`);
  });
}
def('Automation', 'analytics', 'Bot analytics counters (owner)', 'analytics', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const data = analyticsSnapshot(ctx.settings || {});
  const rows = Object.entries(data).sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `𖣘 ➤ ${k} — ${v}`);
  return reply(ctx, treeBox('📊 ANALYTICS', rows.length ? rows : ['𖣘 ➤ No activity recorded yet.']));
});
def('Automation', 'modstats', 'Group moderation statistics', 'modstats', async ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const data = analyticsSnapshot(ctx.settings || {});
  const warnPrefix = ctx.session?.id ? `${ctx.session.id}:${ctx.jid}:` : `${ctx.jid}:`;
  const warnings = Object.entries(setting(ctx, 'warnings', {}) || {})
    .filter(([k]) => k.startsWith(warnPrefix)).length;
  const active = GROUP_FEATURES.filter(f => groupToggle(ctx.settings, f.name, ctx.jid, ctx.session?.id)).length;
  return reply(ctx, treeBox('🛡️ MODERATION', [
    `𖣘 ➤ Active anti/auto features — ${active}/${GROUP_FEATURES.length}`,
    `𖣘 ➤ Warned members — ${warnings}`,
    `𖣘 ➤ Violations deleted — ${data.violations || 0}`,
    `𖣘 ➤ Warnings given — ${data.warns || 0}`,
    `𖣘 ➤ Auto-kicks — ${data.kicks || 0}`,
  ]));
});
def('Automation', 'backupnow', 'Back up settings to Supabase now (owner)', 'backupnow', async ctx => {
  if (!(await requireOwner(ctx))) return;
  if (ctx.store?.setSetting) {
    ctx.store.settings = ctx.settings;
    const backup = await autoBackupSettings(ctx.store, { force: true });
    return reply(ctx, `✅ Settings backed up to Supabase at ${backup.at}.`);
  }
  return fail(ctx, 'Backup needs the platform store (Supabase).');
});
def('Automation', 'lastbackup', 'Show last automatic settings backup', 'lastbackup', async ctx => {
  if (!(await requireOwner(ctx))) return;
  const backup = setting(ctx, 'settingsBackup');
  return reply(ctx, backup?.at
    ? `Last settings backup: ${backup.at}\nKeys saved: ${Object.keys(backup.settings || {}).length}`
    : 'No settings backup yet. Auto-backup runs daily, or use .backupnow');
});

// ---------- Group mass-admin (safeguarded) ----------
const protectedJids = (ctx, meta) => new Set([
  userPart(ctx.sock?.user?.id), userPart(ctx.sender),
  userPart(ctx.session?.number),
  ...(ownSetting(ctx, 'owner_numbers', []) || []).map(userPart),
  ...(meta?.participants || []).filter(p => p.admin).map(p => userPart(p.id)),
].filter(Boolean));
async function massRemove(ctx, targets, label) {
  const meta = await requireAdmin(ctx);
  if (!meta) return;
  const keep = protectedJids(ctx, meta);
  const victims = (meta.participants || [])
    .map(p => p.id)
    .filter(jid => targets(jid) && !keep.has(userPart(jid)));
  if (!victims.length) return reply(ctx, `No removable members matched ${label}. Admins/owner/bot are always protected.`);
  let removed = 0;
  for (let i = 0; i < victims.length; i += 20) {
    const batch = victims.slice(i, i + 20);
    try { await ctx.sock.groupParticipantsUpdate(ctx.jid, batch, 'remove'); removed += batch.length; }
    catch { /* keep going with next batch */ }
  }
  recordAnalytics('kicks', removed);
  return reply(ctx, `✅ Removed ${removed}/${victims.length} member(s) ${label}. Admins/owner/bot were protected.`);
}
def('Group', 'kickall', 'Remove all non-admin members (confirm required)', 'kickall confirm', async ctx => {
  if ((ctx.args[0] || '').toLowerCase() !== 'confirm') {
    return reply(ctx, `⚠️ This removes every non-admin member.\nType: ${prefixOf(ctx)}kickall confirm`);
  }
  return massRemove(ctx, () => true, '(all non-admins)');
});
def('Group', 'kickcountry', 'Remove members of one country code (confirm required)', 'kickcountry <code> confirm', async ctx => {
  const code = (ctx.args[0] || '').replace(/\D/g, '');
  if (!code || code.length > 4) return usage(ctx, 'kickcountry 254 confirm');
  if ((ctx.args[1] || '').toLowerCase() !== 'confirm') {
    return reply(ctx, `⚠️ This removes every +${code} non-admin member.\nType: ${prefixOf(ctx)}kickcountry ${code} confirm`);
  }
  return massRemove(ctx, jid => userPart(jid).startsWith(code), `(+${code})`);
});
for (const [name, action, label] of [['promoteall', 'promote', 'promoted'], ['demoteall', 'demote', 'demoted']]) {
  def('Group', name, `${action === 'promote' ? 'Make all members admins' : 'Remove admin from all admins'} (confirm required)`, `${name} confirm`, async ctx => {
    if ((ctx.args[0] || '').toLowerCase() !== 'confirm') {
      return reply(ctx, `⚠️ Type: ${prefixOf(ctx)}${name} confirm`);
    }
    const meta = await requireAdmin(ctx);
    if (!meta) return;
    const keep = protectedJids(ctx, meta);
    const targets = (meta.participants || [])
      .filter(p => (action === 'promote' ? !p.admin : p.admin === 'admin'))
      .map(p => p.id)
      .filter(jid => action === 'promote' ? userPart(jid) !== userPart(ctx.sock?.user?.id) : !keep.has(userPart(jid)));
    if (!targets.length) return reply(ctx, 'Nobody to change.');
    let done = 0;
    for (let i = 0; i < targets.length; i += 20) {
      try { await ctx.sock.groupParticipantsUpdate(ctx.jid, targets.slice(i, i + 20), action); done += Math.min(20, targets.length - i); }
      catch { /* next batch */ }
    }
    return reply(ctx, `✅ ${done}/${targets.length} member(s) ${label}.`);
  });
}
def('Group', 'pending', 'List pending join requests', 'pending', async ctx => {
  if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
  if (typeof ctx.sock.groupRequestParticipantsList !== 'function') return fail(ctx, 'Join requests are unavailable on this session.');
  const list = await ctx.sock.groupRequestParticipantsList(ctx.jid).catch(() => []);
  if (!list?.length) return reply(ctx, 'No pending join requests.');
  return reply(ctx, treeBox('📥 JOIN REQUESTS', list.slice(0, 30).map(r => `𖣘 ➤ +${userPart(r.jid || r.id)}`)));
});
for (const [name, action, label] of [['approveall', 'approve', 'approved'], ['rejectall', 'reject', 'rejected']]) {
  def('Group', name, `${action === 'approve' ? 'Approve' : 'Reject'} all pending join requests`, name, async ctx => {
    if (!(await requireAdmin(ctx))) return;
    if (typeof ctx.sock.groupRequestParticipantsList !== 'function'
      || typeof ctx.sock.groupRequestParticipantsUpdate !== 'function') {
      return fail(ctx, 'Join requests are unavailable on this session.');
    }
    const list = await ctx.sock.groupRequestParticipantsList(ctx.jid).catch(() => []);
    const jids = (list || []).map(r => r.jid || r.id).filter(Boolean);
    if (!jids.length) return reply(ctx, 'No pending join requests.');
    await ctx.sock.groupRequestParticipantsUpdate(ctx.jid, jids, action).catch(() => {});
    return reply(ctx, `✅ ${jids.length} join request(s) ${label}.`);
  });
}
def('Group', 'groupsettings', 'Show this group anti/auto settings', 'groupsettings', async ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const p = prefixOf(ctx);
  const rows = GROUP_FEATURES.map(f =>
    `𖣘 ➤ ${p}${f.name} — ${groupToggle(ctx.settings, f.name, ctx.jid, ctx.session?.id) ? 'ON' : 'OFF'}`);
  return reply(ctx, treeBox('⚙️ GROUP SETTINGS', rows));
});
def('Group', 'setrules', 'Set group rules text', 'setrules <text>', async ctx => {
  if (!(await requireAdmin(ctx, { botAdmin: false }))) return;
  if (!ctx.argText) return usage(ctx, 'setrules <text>');
  await saveSetting(ctx, 'group_rules', withGroupSetting(ctx.settings || {}, ctx.session?.id, 'group_rules', ctx.jid, ctx.argText.slice(0, 1000)));
  return reply(ctx, '✅ Group rules saved. Members: .rules');
});
def('Group', 'rules', 'Show group rules', 'rules', ctx => {
  if (!isGroup(ctx)) return fail(ctx, 'This command works in a group only.');
  const rules = groupSettingOf(ctx.settings || {}, ctx.session?.id, 'group_rules', ctx.jid);
  return reply(ctx, rules ? `📜 Group rules:\n${rules}` : 'No rules set yet. Admin: .setrules <text>');
});


// ---------- GameX (games.lupinverse.site) ----------
// Catalog + buy + direct link over the signed interlock in src/gamex.js
// (no API key, no env). Buttons ON: list/quick buttons whose tap sends
// the command text (e.g. .buygame <id>). Buttons OFF (default): plain
// numbered list with the command to type.
const gamexFetch = ctx => ctx.gamexFetch || fetch;
const isSuperSender = ctx => isSuperAdminNumber(userPart(ctx.sender))
  || Boolean(ctx.msg?.key?.fromMe
    && isSuperAdminNumber(userPart(ctx.session?.number || ctx.sock?.user?.id)));
async function gamexCall(ctx, fn) {
  try { return await fn(); }
  catch (e) { await fail(ctx, e?.message || 'GameX haipatikani sasa. Jaribu tena baadae.'); return undefined; }
}
const gameLine = (g, i, p) => {
  const tag = gameTagLabel(g);
  return `${i + 1}. *${g.name}* — ${fmtPrice(g.price)}${g.size ? ` · ${g.size}` : ''}${tag ? ` · ${tag}` : ''}\n   Nunua: ${p}buygame ${g.id}`;
};
// .games list: fetch a big pool (50), then rank/filter locally (gamex.js):
// big titles first (GTA, Mortal Kombat, Spider-Man, God Hand, God of War),
// PSP & mods next, then the rest of the catalog. DLS/PUBG/CODM/eFootball
// are excluded from the list. `.games psp` / `.games mods` search the
// PSP/mod tags in the pool (catalog search may not match tags), keeping
// big PSP/mod titles first. Buttons ON: tap a list row to buy
// (.buygame <id>); OFF or list rejected: numbered list with the command.
def('GameX', 'games', 'GameX catalog — big games first, PSP & mods, tap to buy', 'games [search|psp|mods]', async ctx => {
  const p = prefixOf(ctx);
  const search = (ctx.argText || '').trim();
  const key = search.toLowerCase().replace(/\s+/g, ' ');
  const pspSearch = /^(psp|psp games?)$/.test(key);
  const modSearch = /^(mods?|mods? games?)$/.test(key);
  const bothSearch = /^(psp (and )?mods?|mods? (and )?psp)$/.test(key);
  const sectionSearch = pspSearch || modSearch || bothSearch;
  const fetched = await gamexCall(ctx, () => fetchGames({
    search: sectionSearch ? '' : search, limit: 50, fetchFn: gamexFetch(ctx),
  }));
  if (!fetched) return;
  const pool = pspSearch ? fetched.filter(isPspGame)
    : modSearch ? fetched.filter(isModGame)
      : bothSearch ? fetched.filter(g => isPspGame(g) || isModGame(g))
        : fetched;
  const sections = rankGames(pool, { limit: 20 });
  if (!sections.length) {
    return reply(ctx, search
      ? `🎮 Hakuna game iliyopatikana kwa "${search}". Jaribu ${p}games`
      : '🎮 Hakuna games kwa sasa. Jaribu tena baadae.', { noButtons: true });
  }
  let n = 0;
  const rows = [];
  for (const s of sections) {
    rows.push('', `*${s.title}*`,
      ...s.games.map(g => `𖣘 ➤ ${gameLine(g, n++, p)}`));
  }
  const body = treeBox(search ? `🕹️ GAMEX — ${search.toUpperCase()}` : '🕹️ GAMEX GAMES', [
    ...rows,
    '',
    `𖣘 ➤ Tafuta: ${p}games <jina>`,
    `𖣘 ➤ PSP: ${p}games psp · Mods: ${p}games mods`,
    `𖣘 ➤ Maelezo: ${p}game <jina/id>`,
  ]);
  if (!buttonsEnabled(ctx)) return reply(ctx, body, { noButtons: true });
  const content = { list: {
    title: '🕹️ GameX Games', body,
    footer: 'games.lupinverse.site', buttonText: '🛒 Nunua game',
    sections: sections.map(s => ({ title: s.title, rows: s.games.map(g => {
      const tag = gameTagLabel(g);
      return {
        id: buttonIdForCommand(`buygame ${g.id}`),
        title: `🛒 ${g.name}`.slice(0, 60),
        description: `${fmtPrice(g.price)}${g.size ? ` · ${g.size}` : ''}${tag ? ` · ${tag}` : ''} — tap to buy`,
      };
    }) })),
  } };
  try { return await sendRaw(ctx, content); }
  catch { return reply(ctx, body, { noButtons: true }); }
}, ['gamex', 'shopgames']);
def('GameX', 'game', 'GameX game details + Buy button', 'game <name/id>', async ctx => {
  const p = prefixOf(ctx);
  const wanted = (ctx.argText || '').trim();
  if (!wanted) return usage(ctx, 'game <name/id>  e.g. game gta');
  const game = await gamexCall(ctx, () => fetchGame(wanted, { fetchFn: gamexFetch(ctx) }));
  if (!game) return;
  const lines = [
    `🕹️ *${game.name}*`, '',
    `💰 Bei: *${fmtPrice(game.price)}*`,
    ...(game.size ? [`📦 Size: ${game.size}`] : []),
    ...(game.category ? [`🏷️ Category: ${game.category}`] : []),
    ...(game.views != null ? [`👁️ Views: ${Number(game.views).toLocaleString('en-US')}`] : []),
    ...(game.downloads != null ? [`⬇️ Downloads: ${Number(game.downloads).toLocaleString('en-US')}`] : []),
    ...(game.description ? ['', game.description] : []),
    '', `Nunua: ${p}buygame ${game.id}`,
  ];
  const body = lines.join('\n');
  if (!buttonsEnabled(ctx)) {
    return game.image && /^https?:\/\//.test(game.image)
      ? reply(ctx, body, { image: { url: game.image }, noButtons: true })
      : reply(ctx, body, { noButtons: true });
  }
  const content = { interactive: {
    ...(game.image && /^https?:\/\//.test(game.image) ? { header: { image: { url: game.image } } } : {}),
    body, footer: 'games.lupinverse.site',
    nativeFlow: { buttons: [
      quickButton(`buygame ${game.id}`, `🛒 Buy ${fmtPrice(game.price)}`),
      quickButton('games', '🕹️ More games'),
      quickButton('menu', '📋 Menu'),
    ] },
  } };
  try { return await sendRaw(ctx, content); }
  catch { return reply(ctx, body, { noButtons: true }); }
});
def('GameX', 'buygame', 'Buy a GameX game — USSD prompt, link after payment', 'buygame <id> [phone]', async ctx => {
  const p = prefixOf(ctx);
  const [gameId, rawPhone] = ctx.args || [];
  if (!gameId) return usage(ctx, 'buygame <id> [phone]  — ona games: games');
  const buyer = userPart(ctx.sender);
  const phone = normalizePhone(rawPhone || buyer);
  if (!phone) return fail(ctx, 'Weka namba sahihi ya kulipia. Mfano: .buygame <id> 0712345678');
  const order = await gamexCall(ctx, () => createOrder(
    { gameId, phone }, { fetchFn: gamexFetch(ctx) }));
  if (!order) return;
  const title = order.game?.name || `Game ${gameId}`;
  if (order.status === 'paid') {
    return reply(ctx, [
      `✅ *${title}* — tayari imelipiwa!`, '',
      ...(order.downloadUrl ? [`⬇️ Download link:\n${order.downloadUrl}`] : [`Ingia ${GAMEX_BASE} kupakua.`]),
    ].join('\n'), { noButtons: true });
  }
  if (order.status === 'failed') return fail(ctx, `Order imeshindikana. Jaribu tena: ${p}buygame ${gameId}`);
  await reply(ctx, box('📲 Payment Prompt Sent', [
    `Game: ${title}`,
    ...(order.amount ? [`Amount: TZS ${order.amount.toLocaleString('en-US')}`] : []),
    `Number: ${phone}`,
    '',
    'Check your phone and confirm with your PIN.',
    'Waiting for confirmation…',
  ]), { noButtons: true });
  if (!order.id) {
    return reply(ctx, `Ukimaliza kulipa, link itatumwa. Au angalia ${GAMEX_BASE}`, { noButtons: true });
  }
  // Poll GameX until paid, then send the direct download link here.
  const attempts = ctx.gamexPollAttempts ?? 24;
  const delayMs = ctx.gamexPollMs ?? 5000;
  for (let i = 0; i < attempts; i++) {
    await sleep(delayMs);
    const st = await orderStatus(order.id, { phone, fetchFn: gamexFetch(ctx) }).catch(() => null);
    if (!st) continue;
    if (st.status === 'paid') {
      return reply(ctx, [
        `✅ *Malipo yamethibitishwa!*`, '',
        `🕹️ ${st.game?.name || title}`,
        ...(st.amount || order.amount ? [`💰 TZS ${(st.amount || order.amount).toLocaleString('en-US')}`] : []),
        '',
        ...(st.downloadUrl ? [`⬇️ Download link:\n${st.downloadUrl}`] : [`Ingia ${GAMEX_BASE} kupakua game yako.`]),
      ].join('\n'), { noButtons: true });
    }
    if (st.status === 'failed') return fail(ctx, `Malipo hayakukamilika. Jaribu tena: ${p}buygame ${gameId}`);
  }
  return reply(ctx, `⏳ Bado tunasubiri malipo. Ukishalipa na link haijafika, angalia ${GAMEX_BASE} au jaribu ${p}buygame ${gameId} tena.`,
    { noButtons: true });
}, ['buygames']);
// Direct link is AUTO-DISABLED for normal users: only the super admin
// and empowered numbers get it. Everyone else must buy first.
def('GameX', 'gamelink', 'Direct download link (super admin / empowered only)', 'gamelink <id>', async ctx => {
  const p = prefixOf(ctx);
  const [gameId] = ctx.args || [];
  if (!gameId) return usage(ctx, 'gamelink <id>');
  if (!isSuperSender(ctx)) {
    return reply(ctx, `🔒 Nunua game kwanza ndio upate download link.\n🛒 ${p}buygame ${gameId}\n🕹️ Games zote: ${p}games`,
      { noButtons: true });
  }
  // No link endpoint on GameX: order with the empowered own number and
  // it returns status 'completed' with download_url attached.
  const own = isSuperAdminNumber(userPart(ctx.sender)) ? userPart(ctx.sender)
    : userPart(ctx.session?.number || ctx.sock?.user?.id);
  const order = await gamexCall(ctx, () => fetchEmpoweredLink(
    gameId, own, { fetchFn: gamexFetch(ctx) }));
  if (!order) return;
  if (order.status !== 'paid' || !order.downloadUrl) {
    return fail(ctx, 'GameX haijakamilisha order ya empowered kwa namba hii. '
      + `Hakikisha namba ime-empoweriwa GameX (${p}empower <number>), kisha jaribu tena.`);
  }
  return reply(ctx, [
    ...(order.game?.name ? [`🕹️ *${order.game.name}*`, ''] : []),
    `⬇️ Direct link:\n${order.downloadUrl}`,
  ].join('\n'), { noButtons: true });
}, ['directlink']);
// .empower: super admin only. The number becomes super admin unlimited
// everywhere on XBOT (stored in Supabase xbot_settings) and is mirrored
// to GameX over the signed interlock.
async function empowerTarget(ctx) {
  const [target] = targetsOf(ctx);
  const raw = target ? userPart(target) : (ctx.args?.[0] || '');
  return normalizePhone(raw);
}
async function saveEmpowered(ctx, list) {
  setEmpoweredNumbers(list);
  await saveSetting(ctx, 'empowered_numbers', list);
  ctx.settings.empowered_numbers = list;
}
def('GameX', 'empower', 'Empower a number — super admin unlimited everywhere (super admin only)', 'empower <number>', async ctx => {
  if (!isSuperSender(ctx)) return fail(ctx, 'Super admin only.');
  const num = await empowerTarget(ctx);
  if (!num) return usage(ctx, 'empower <number>  e.g. empower 255712345678');
  if (num === SUPER_ADMIN_NUMBER) return reply(ctx, '👑 Hiyo ni super admin tayari.');
  const list = [...new Set([...empoweredNumbers(), num])];
  await saveEmpowered(ctx, list);
  const synced = await empowerOnGamex(num, SUPER_ADMIN_NUMBER,
    { fetchFn: gamexFetch(ctx) }).then(() => true).catch(() => false);
  return reply(ctx, [
    `👑 *+${num} empowered!*`,
    'Super admin unlimited everywhere: XBOT (no expiry, no number limit, Xmirror free, owner commands, .gamelink) + GameX.',
    ...(synced ? [] : ['⚠️ GameX sync bado — XBOT side imewashwa, GameX itafuata ikirudi hewani.']),
    `Orodha: ${prefixOf(ctx)}empowered`,
  ].join('\n'), { mentions: [toJid(num)], noButtons: true });
});
def('GameX', 'unempower', 'Remove empowered super admin from a number (super admin only)', 'unempower <number>', async ctx => {
  if (!isSuperSender(ctx)) return fail(ctx, 'Super admin only.');
  const num = await empowerTarget(ctx);
  if (!num) return usage(ctx, 'unempower <number>');
  if (num === SUPER_ADMIN_NUMBER) return fail(ctx, 'Super admin mkuu haondolewi.');
  const list = empoweredNumbers().filter(n => n !== num);
  await saveEmpowered(ctx, list);
  // GameX has no unempower endpoint: removal is XBOT-local only, so the
  // number may stay empowered on GameX until removed there.
  return reply(ctx, [
    `✅ +${num} ameondolewa empowered XBOT.`,
    '⚠️ GameX: kuondoa empowered bado haisupportiwi — namba inaweza kubaki empowered GameX mpaka iondolewe huko.',
  ].join('\n'), { mentions: [toJid(num)], noButtons: true });
});
def('GameX', 'empowered', 'List empowered super admin numbers (super admin only)', 'empowered', async ctx => {
  if (!isSuperSender(ctx)) return fail(ctx, 'Super admin only.');
  const list = empoweredNumbers();
  return reply(ctx, treeBox('👑 EMPOWERED — SUPER ADMINS', [
    `𖣘 ➤ +${SUPER_ADMIN_NUMBER} (mkuu)`,
    ...list.map(n => `𖣘 ➤ +${n}`),
    ...(list.length ? [] : ['', `𖣘 ➤ Hakuna empowered bado. ${prefixOf(ctx)}empower <number>`]),
  ]), { noButtons: true });
}, ['empoweredlist']);


// ---------- NSFW 18+ (adult only, DM only, OFF by default) ----------
// Pics/stickers: waifu.pics public NSFW anime endpoints only (waifu, neko,
// trap, blowjob) — animated adult art, no real people, no other categories.
// Video: links only, from Pornhub's public webmasters search API (legal
// adult tube), with curated search links if the API is down. Searches or
// results suggesting minors, illegal or non-consensual content are refused
// / filtered out. Every command checks nsfwGate() before any fetch/send.
const NSFW_TYPES = ['waifu', 'neko', 'trap', 'blowjob'];
const NSFW_BLOCKED = /\b(child|children|kid|kids|minor|minors|underage|preteen|toddler|infant|teen|teens|teenager|teenagers|loli|lolita|shota|school|schoolgirl|schoolboy|young|little|rape|raped|forced|nonconsensual|non-consensual|unconscious|sleeping|hidden cam|spy cam|revenge|leaked|incest|sister|brother|mother|father|daughter|son|stepmom|stepdad|stepsister|stepbrother|family|bestiality|zoophilia|animal)\b/i;
export const nsfwSearchBlocked = text => NSFW_BLOCKED.test(String(text || ''));
const nsfwTypeOf = ctx => {
  const t = String(ctx.args?.[0] || 'waifu').toLowerCase();
  return NSFW_TYPES.includes(t) ? t : null;
};
// Only accept image URLs served by waifu.pics itself (no arbitrary hosts).
function nsfwImageUrlOk(url) {
  try {
    const u = new URL(String(url || ''));
    return u.protocol === 'https:' && (u.hostname === 'i.waifu.pics' || u.hostname.endsWith('.waifu.pics'));
  } catch { return false; }
}
async function nsfwImageUrl(type) {
  const d = await fetchJson(`https://api.waifu.pics/nsfw/${type}`);
  if (!nsfwImageUrlOk(d?.url)) throw new Error('bad image url');
  return d.url;
}
async function nsfwImageUrls(type, count) {
  const urls = [];
  try {
    const d = await fetchJson(`https://api.waifu.pics/many/nsfw/${type}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ exclude: [] }),
    });
    for (const u of d?.files || []) if (nsfwImageUrlOk(u) && !urls.includes(u)) urls.push(u);
  } catch { /* fall through to single-image endpoint */ }
  for (let tries = 0; urls.length < count && tries < count + 3; tries++) {
    const u = await nsfwImageUrl(type).catch(() => null);
    if (u && !urls.includes(u)) urls.push(u);
  }
  if (!urls.length) throw new Error('no images');
  return urls.slice(0, count);
}
async function nsfwStickerBuffer(url) {
  const res = await fetchWithTimeout(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers?.get?.('content-type') || '';
  if (type && !type.startsWith('image/')) throw new Error('not an image');
  const buf = Buffer.from(await res.arrayBuffer());
  if (!buf.length || buf.length > 10 * 1024 * 1024) throw new Error('bad image size');
  return toStickerBuffer(buf); // existing sticker helper (sharp -> WebP)
}

def(NSFW_CATEGORY, 'nsfw', 'NSFW 18+ on/off and menu (adults, DM only)', 'nsfw [on|off]', async ctx => {
  const arg = String(ctx.args?.[0] || '').toLowerCase();
  if (isGroup(ctx)) return reply(ctx, nsfwGateText(ctx), { noButtons: true });
  if (arg === 'on') {
    await setNsfwConfirmed(ctx, true); // ".nsfw on" = I am 18+
    return reply(ctx, `✅ 18+ confirmed — NSFW is ON (DM only). Turn it off anytime: ${prefixOf(ctx)}nsfw off\n\n${categoryMenu(ctx, NSFW_CATEGORY)}`, { noButtons: true });
  }
  if (arg === 'off') {
    await setNsfwConfirmed(ctx, false);
    return reply(ctx, '✅ NSFW is OFF. 18+ confirmation removed for this DM.', { noButtons: true });
  }
  if (arg) return usage(ctx, 'nsfw [on|off]  —  on = I am 18+');
  if (!await nsfwGate(ctx)) return;
  return reply(ctx, categoryMenu(ctx, NSFW_CATEGORY), { noButtons: true });
});
for (const type of NSFW_TYPES) {
  def(NSFW_CATEGORY, `nsfw${type}`, `Adult anime ${type} image (18+, DM only)`, `nsfw${type}`, async ctx => {
    if (!await nsfwGate(ctx)) return;
    return api(ctx, `NSFW ${type} image`, async () =>
      reply(ctx, `🔞 NSFW ${type} (18+)`, { image: { url: await nsfwImageUrl(type) }, noButtons: true }));
  });
}
def(NSFW_CATEGORY, 'nsfwvideo', 'Adult video links from a legal tube site (18+, DM only)', 'nsfwvideo [search]', async ctx => {
  if (!await nsfwGate(ctx)) return;
  const query = String(ctx.argText || '').trim().slice(0, 80) || 'hentai';
  if (nsfwSearchBlocked(query)) {
    return fail(ctx, 'That search is not allowed. Adults only — no minors, illegal or non-consensual content.');
  }
  const curated = () => reply(ctx, box('🔞 NSFW Videos (18+)', [
    `Search: ${query}`, '',
    `1. Pornhub search\nhttps://www.pornhub.com/video/search?search=${encodeURIComponent(query)}`,
    `2. XVideos search\nhttps://www.xvideos.com/?k=${encodeURIComponent(query)}`,
  ]), { noButtons: true });
  try {
    const d = await fetchJson(`https://www.pornhub.com/webmasters/search?search=${encodeURIComponent(query)}&ordering=mostviewed&period=alltime&thumbsize=medium`);
    const videos = (d?.videos || []).filter(v => {
      if (!v?.title || !v?.url || nsfwSearchBlocked(`${v.title} ${(v.tags || []).join(' ')} ${(v.categories || []).join(' ')}`)) return false;
      try {
        const u = new URL(v.url);
        return u.protocol === 'https:' && (u.hostname === 'www.pornhub.com' || u.hostname === 'pornhub.com')
          && u.pathname === '/view_video.php' && Boolean(u.searchParams.get('viewkey'));
      } catch { return false; }
    }).slice(0, 5);
    if (!videos.length) return curated();
    return reply(ctx, box('🔞 NSFW Videos (18+)', [
      `Search: ${query}`, '',
      ...videos.flatMap((v, i) => [
        `${i + 1}. ${String(v.title).replace(/\s+/g, ' ').slice(0, 90)}${v.duration ? ` (${v.duration})` : ''}`,
        v.url,
      ]),
    ]), { noButtons: true });
  } catch { return curated(); } // API down: curated legal search links only
}, ['nsfwvideos']);
def(NSFW_CATEGORY, 'nsfwsticker', 'Adult anime image as a sticker (18+, DM only)', 'nsfwsticker [waifu|neko|trap|blowjob]', async ctx => {
  if (!await nsfwGate(ctx)) return;
  const type = nsfwTypeOf(ctx);
  if (!type) return usage(ctx, 'nsfwsticker [waifu|neko|trap|blowjob]');
  return api(ctx, 'NSFW sticker', async () =>
    send(ctx, { sticker: await nsfwStickerBuffer(await nsfwImageUrl(type)), noButtons: true }));
});
def(NSFW_CATEGORY, 'nsfwpack', 'Pack of 5 adult anime stickers (18+, DM only)', 'nsfwpack [waifu|neko|trap|blowjob]', async ctx => {
  if (!await nsfwGate(ctx)) return;
  const type = nsfwTypeOf(ctx);
  if (!type) return usage(ctx, 'nsfwpack [waifu|neko|trap|blowjob]');
  return api(ctx, 'NSFW sticker pack', async () => {
    const stickers = [];
    for (const url of await nsfwImageUrls(type, 5)) {
      const sticker = await nsfwStickerBuffer(url).catch(() => null);
      if (sticker) stickers.push(sticker);
    }
    if (!stickers.length) throw new Error('no stickers');
    await reply(ctx, `🔞 NSFW sticker pack (${stickers.length} stickers)…`, { noButtons: true });
    for (const sticker of stickers) await send(ctx, { sticker, noButtons: true });
  });
}, ['nsfwstickerpack']);

// ---------- extra categories (Sports/Anime/Text Effects/Logo/Education/
// Religion/Health/Finance/Science/Geography) ----------
registerExtraCommands(def, {
  reply, usage, fail, box, pick, randInt, fmtNum, fetchJson, api, hashCode,
  sendImage: (ctx, buffer, caption) => send(ctx, { image: buffer, caption }),
});
registerMoreCommands(def, {
  reply, usage, fail, box, treeBox, pick, randInt, fetchJson, fetchText, api,
  send, quotedBuffer, setting, saveSetting, userPart, targetsOf, askGroq,
  sendDownload, safeHttpUrl, hostOf,
});
registerSmartCommands(def, {
  reply, usage, fail, box, treeBox, send, setting, saveSetting, prefixOf,
  botName, askGroq, fetchJson, userPart, isOwner, requireOwner, groupMeta,
  quotedOf, mediaOf, quotedBuffer, isGroup,
});

// ---------- dispatcher ----------
export async function handleCommand(ctx) {
  if (!ctx?.sock || !ctx.jid) return false;
  ctx.settings = ctx.settings || {};
  syncEmpoweredFromSettings(ctx.settings); // empowered = super admin
  ctx.prefix = prefixOf(ctx);
  ctx.sender = ctx.sender || ctx.msg?.key?.participant || ctx.jid;
  const text = String(ctx.text || '').trim();

  let name = String(ctx.cmd || '').toLowerCase();
  let args = Array.isArray(ctx.args) ? ctx.args.filter(a => a !== '') : [];
  if (!name && text) {
    const body = text.startsWith(ctx.prefix) ? text.slice(ctx.prefix.length).trim() : text;
    const parts = body.split(/\s+/).filter(Boolean);
    if (text.startsWith(ctx.prefix) || byName.has((parts[0] || '').toLowerCase())) {
      name = (parts[0] || '').toLowerCase();
      if (!args.length) args = parts.slice(1);
    }
  }
  if (!name) return false;

  const cmd = byName.get(name);
  if (!cmd) {
    if (ctx.cmd || text.startsWith(ctx.prefix)) {
      await fail(ctx, `Unknown command "${name}". Try ${ctx.prefix}menu`).catch(() => {});
      return true;
    }
    return false;
  }

  // Xmirror kill-switch: while ON, NO command runs except exactly
  // `.wa-mirror off` — not .wa-mirror on, not aliases, nothing else.
  if (mirrorEnabled(ctx.settings, ctx.session?.id)
    && !(name === 'wa-mirror' && (args[0] || '').toLowerCase() === 'off')) return false;
  ctx.cmdName = cmd.name;
  ctx.args = args;
  ctx.argText = args.join(' ').trim();

  // Self mode + bans (owner always passes).
  if (!isOwner(ctx)) {
    if (['private', 'self'].includes(ownSetting(ctx, 'mode', 'public'))) return false;
    const banned = ownSetting(ctx, 'banned_numbers', []) || [];
    if (banned.some(n => userPart(n) === userPart(ctx.sender))) {
      await fail(ctx, 'You are banned from using this bot.').catch(() => {});
      return true;
    }
  }
  recordAnalytics('commands');
  const sid = ctx.session?.id;
  if (sessionToggle(ctx.settings, sid, 'autoread') && typeof ctx.sock.readMessages === 'function' && ctx.msg?.key) {
    ctx.sock.readMessages([ctx.msg.key]).catch(() => {});
  }
  if (sessionToggle(ctx.settings, sid, 'autorecording')) {
    ctx.sock.sendPresenceUpdate?.('recording', ctx.jid).catch(() => {});
  } else if (sessionToggle(ctx.settings, sid, 'autotyping')) {
    ctx.sock.sendPresenceUpdate?.('composing', ctx.jid).catch(() => {});
  }
  if (sessionToggle(ctx.settings, sid, 'autoreact') && !ctx.msg?.key?.fromMe && ctx.msg?.key) {
    ctx.sock.sendMessage(ctx.jid, { react: { text: ownSetting(ctx, 'autoreact_emoji', '❤️'), key: ctx.msg.key } }).catch(() => {});
  }

  try {
    await cmd.run(ctx);
  } catch (err) {
    console.error(`[XBOT] ${cmd.name} failed:`, err?.message || err);
    await fail(ctx, 'Something went wrong running that command.').catch(() => {});
  }
  return true;
}
