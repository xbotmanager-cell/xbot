// XBOT message engine: one place that understands every WhatsApp message
// shape Baileys can deliver, so quoted/reply media commands never miss.
//
// Shapes covered:
// - wrappers: ephemeral (disappearing), viewOnce / viewOnceV2 /
//   viewOnceV2Extension, documentWithCaption, edited, associatedChild,
//   pollCreationOptionImage, groupStatus / groupStatusV2, audioSticker
//   (same list Baileys normalizeMessageContent unwraps), nested any depth
// - contextInfo on ANY content type (extendedText, image, video, audio,
//   sticker, document, location, contact, poll, buttons/list/template/
//   interactive responses, groupInvite, product, order, event, ...),
//   found by deep search that never descends into the quoted message
// - media inside interactive/buttons/template headers and product images
// - command text from conversation, extendedText, media captions
//   (image/video/document), buttons/template/interactive bodies
export const WRAPPERS = [
  'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2',
  'viewOnceMessageV2Extension', 'documentWithCaptionMessage',
  'editedMessage', 'associatedChildMessage', 'pollCreationOptionImageMessage',
  'groupStatusMessage', 'groupStatusMessageV2', 'audioStickerMessage',
  'deviceSentMessage',
];
export const MEDIA_TYPES = ['imageMessage', 'videoMessage', 'stickerMessage', 'audioMessage', 'documentMessage'];

// Accept a raw message content ({imageMessage:{...}}) or a full WAMessage
// ({key, message:{...}}). Returns the content object (or null).
export function contentOf(message) {
  if (!message || typeof message !== 'object') return null;
  if (message.message && typeof message.message === 'object'
    && (message.key || message.messageTimestamp !== undefined)) return message.message;
  return message;
}

export function unwrapMessage(message) {
  let node = contentOf(message);
  for (let depth = 0; depth < 10 && node; depth += 1) {
    const key = WRAPPERS.find(k => node[k]?.message && typeof node[k].message === 'object');
    if (!key) break;
    node = node[key].message;
  }
  return node || null;
}

export function wrapperFlags(message) {
  let node = contentOf(message);
  let viewOnce = false;
  let groupStatus = false;
  let statusMention = false;
  let groupStatusMention = false;
  let ephemeral = false;
  // Baileys flags group-status stanzas on the message itself, and WA Web
  // marks the inner content contextInfo.isGroupStatus.
  if (message?.isGroupStatus === true || message?.statusKind === 'group') groupStatus = true;
  for (let depth = 0; depth < 10 && node; depth += 1) {
    if (node.viewOnceMessage || node.viewOnceMessageV2 || node.viewOnceMessageV2Extension) viewOnce = true;
    if (node.groupStatusMessage || node.groupStatusMessageV2) groupStatus = true;
    if (node.groupStatusMentionMessage) { statusMention = true; groupStatusMention = true; }
    if (node.statusMentionMessage) statusMention = true;
    if (node.ephemeralMessage) ephemeral = true;
    const key = WRAPPERS.find(k => node[k]?.message && typeof node[k].message === 'object');
    if (!key) break;
    node = node[key].message;
  }
  const inner = unwrapMessage(message);
  if (inner?.imageMessage?.viewOnce || inner?.videoMessage?.viewOnce || inner?.audioMessage?.viewOnce) viewOnce = true;
  if (contextInfoOf(message)?.isGroupStatus) groupStatus = true;
  return { viewOnce, groupStatus, statusMention, groupStatusMention, ephemeral };
}

// System / addon notices are not chat content: protocol (revoke, edit,
// status-mention, ephemeral setting...), status-mention notices, reactions
// and other addons that refer to another message, plus status/newsletter
// posts. The bot must never answer, auto-react to, or anti-bug-flag these
// (an unknown system shape used to look like a "bug payload", so the bot
// deleted + warned in the group — the stray "Waiting for this message").
// Dedicated, opt-in handlers (antidelete revoke, status auto-view/react
// toggles, channel auto-react, antigroupstatus) are the only exceptions.
export const SYSTEM_MESSAGE_KEYS = [
  'protocolMessage', 'groupStatusMentionMessage', 'statusMentionMessage',
  'reactionMessage', 'encReactionMessage', 'pollUpdateMessage',
  'encCommentMessage', 'encEventResponseMessage', 'eventResponseMessage',
  'secretEncryptedMessage', 'keepInChatMessage', 'pinInChatMessage',
  'senderKeyDistributionMessage', 'newsletterAdminInviteMessage',
];

// Kind of system message, or null for real chat content. Accepts a full
// WAMessage ({key, message}) or raw content.
export function systemMessageKind(message) {
  const jid = String(message?.key?.remoteJid || '');
  const content = contentOf(message) || {};
  const flags = wrapperFlags(message);
  if (flags.groupStatusMention) return 'group-status-mention';
  if (flags.statusMention) return 'status-mention';
  const inner = unwrapMessage(message) || {};
  if (inner.protocolMessage) return 'protocol';
  // Addon shapes win over the chat JID: a reaction/protocol notice inside
  // status@broadcast or a newsletter is not a status/channel post.
  const key = SYSTEM_MESSAGE_KEYS.find(k => inner[k] || content[k]);
  if (key) return key === 'reactionMessage' || key === 'encReactionMessage' ? 'reaction' : 'addon';
  if (jid === 'status@broadcast') return 'status-broadcast';
  if (jid.endsWith('@newsletter')) return 'newsletter';
  if (jid.endsWith('@broadcast')) return 'broadcast';
  if (flags.groupStatus) return 'group-status';
  const keys = Object.keys(inner).filter(k => k !== 'messageContextInfo');
  if (!keys.length) return 'addon'; // context-only / empty notice
  return null;
}
export const isSystemMessage = message => systemMessageKind(message) !== null;
export const isViewOnce = message => wrapperFlags(message).viewOnce;

// Candidate content objects that may carry media/contextInfo: the unwrapped
// content plus template/buttons/interactive headers and product payloads.
function candidateContents(message) {
  const inner = unwrapMessage(message);
  if (!inner) return [];
  const out = [inner];
  const push = v => { if (v && typeof v === 'object') out.push(unwrapMessage(v) || v); };
  push(inner.interactiveMessage?.header);
  push(inner.buttonsMessage);
  push(inner.templateMessage?.hydratedFourRowTemplate);
  push(inner.templateMessage?.hydratedTemplate);
  push(inner.templateMessage?.fourRowTemplate);
  push(inner.productMessage?.product);
  return out;
}

// { type, data, viewOnce } for the first media payload, or null.
export function findMedia(message) {
  for (const node of candidateContents(message)) {
    for (const type of MEDIA_TYPES) {
      if (node[type] && typeof node[type] === 'object') {
        return { type, data: node[type], viewOnce: isViewOnce(message) };
      }
    }
    // Product catalog image / sticker-pack thumbnail shapes.
    if (node.productImage?.url || node.productImage?.directPath) {
      return { type: 'imageMessage', data: node.productImage, viewOnce: false };
    }
  }
  return null;
}

// Does this media satisfy a command's accepted kinds? A photo sent "as
// document" is a documentMessage with image/* mimetype and must count as
// an image (same for video/audio documents). kinds=null accepts any media.
export function mediaMatches(media, kinds) {
  if (!media) return false;
  if (!kinds || !kinds.length) return true;
  if (kinds.includes(media.type)) return true;
  const mime = String(media.data?.mimetype || '').toLowerCase();
  if (media.type === 'documentMessage') {
    if (kinds.includes('imageMessage') && mime.startsWith('image/')) return true;
    if (kinds.includes('videoMessage') && mime.startsWith('video/')) return true;
    if (kinds.includes('audioMessage') && mime.startsWith('audio/')) return true;
    if (kinds.includes('stickerMessage') && mime === 'image/webp') return true;
  }
  return false;
}

// Deep-search contextInfo. Never descends into quotedMessage (that context
// belongs to the quoted message) or messageContextInfo. Prefers a
// contextInfo that actually carries a quote, then one with mentions.
export function contextInfoOf(message) {
  const root = unwrapMessage(message);
  if (!root) return {};
  let first = null;
  let withMentions = null;
  const seen = new Set();
  const walk = node => {
    if (!node || typeof node !== 'object' || seen.has(node)) return null;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const v of node) { const hit = walk(v); if (hit) return hit; }
      return null;
    }
    const ci = node.contextInfo;
    if (ci && typeof ci === 'object') {
      if (ci.quotedMessage) return ci;
      if (!first) first = ci;
      if (!withMentions && (ci.mentionedJid?.length || ci.groupMentions?.length)) withMentions = ci;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === 'contextInfo' || k === 'quotedMessage' || k === 'messageContextInfo') continue;
      const hit = walk(v);
      if (hit) return hit;
    }
    return null;
  };
  return walk(root) || withMentions || first || {};
}

// The quoted (replied-to) message, or null.
// { message, id, participant, remoteJid }
export function quotedOfMessage(message) {
  const ci = contextInfoOf(message);
  if (!ci.quotedMessage) return null;
  return {
    message: ci.quotedMessage,
    id: ci.stanzaId || ci.quotedStanzaId || null,
    participant: ci.participant || null,
    remoteJid: ci.remoteJid || null,
  };
}

// Command/body text from every shape: plain, extended, media captions,
// buttons/template/interactive bodies. '' when there is none.
export function messageText(message) {
  const m = unwrapMessage(message);
  if (!m) return '';
  if (typeof m.conversation === 'string' && m.conversation) return m.conversation;
  const direct = m.extendedTextMessage?.text
    || m.imageMessage?.caption || m.videoMessage?.caption
    || m.documentMessage?.caption || m.audioMessage?.caption;
  if (direct) return direct;
  for (const node of candidateContents(message)) {
    const t = node.contentText || node.hydratedContentText
      || node.interactiveMessage?.body?.text || node.body?.text
      || node.buttonsMessage?.contentText || node.listMessage?.description
      || node.templateMessage?.hydratedTemplate?.hydratedContentText
      || node.templateMessage?.hydratedFourRowTemplate?.hydratedContentText;
    if (t) return t;
  }
  return '';
}

// Pick the media a reply-media command should use: quoted media first when
// it matches, otherwise media attached to the command message itself
// (e.g. image sent with caption ".stickerpack"). Returns
// { media, quoted } or null.
export function pickReplyMedia(message, kinds) {
  const quoted = quotedOfMessage(message);
  const quotedMedia = quoted ? findMedia(quoted.message) : null;
  if (quotedMedia && mediaMatches(quotedMedia, kinds)) return { media: quotedMedia, quoted };
  const directMedia = findMedia(message);
  if (directMedia && mediaMatches(directMedia, kinds)) return { media: directMedia, quoted: null };
  // Nothing matches: still report what was quoted so callers can hint well.
  if (quotedMedia || directMedia) return { media: quotedMedia || directMedia, quoted, mismatch: true };
  return null;
}
