export interface MirrorChatInfo {
  jid: string;
  number: string;
  name: string | null;
  pic: string | null;
  isGroup?: boolean;
  participants?: number | null;
}

export interface MirrorMedia {
  url: string;
  publicId: string | null;
  resourceType: string;
  format: string;
  bytes: number;
  width: number | null;
  height: number | null;
  duration: number | null;
  mime: string | null;
  fileName: string | null;
  seconds: number | null;
  stickerKind?: 'normal' | 'animated' | 'sound' | 'lottie' | 'pack' | null;
  soundUrl?: string | null;
  stickers?: string[];
  packName?: string | null;
}

export type MirrorFeature =
  | 'numbers' | 'video' | 'audio' | 'sticker' | 'image' | 'document' | 'groups' | 'calls' | 'send';

export interface MirrorPack {
  id: string;
  label: string;
  price_tzs: number;
  days: number | null;
  forever?: boolean;
  features: MirrorFeature[];
  blurb: string;
  unlocked: boolean;
  expires_at: string | null;
}

export interface MirrorUnlocks {
  free?: boolean;
  features: Record<MirrorFeature, { unlocked: boolean; expires_at: string | null; forever?: boolean; free?: boolean }>;
  packs: MirrorPack[];
}

export interface MirrorMessage {
  id: string;
  fromMe: boolean;
  senderName: string | null;
  senderKey?: string | null;
  type: string;
  label: string | null;
  media?: MirrorMedia | null;
  mediaFeature?: MirrorFeature | null;
  text: string;
  quoted: { text: string; media: string | null } | null;
  status: number;
  at: number;
  reactions: string[];
  deleted: boolean;
}

export interface MirrorChat {
  info: MirrorChatInfo;
  messages: MirrorMessage[];
  lastAt: number;
  typing: boolean;
}

export interface MirrorCall {
  id: string | null;
  chatKey: string | null;
  name: string | null;
  pic: string | null;
  isVideo: boolean;
  isGroup: boolean;
  direction: string;
  outcome: string;
  durationSecs: number;
  at: number;
}

export type MirrorEvent =
  | { kind: 'message'; chatJid: string; chat: MirrorChatInfo; message: Omit<MirrorMessage, 'reactions' | 'deleted'> }
  | { kind: 'group-info'; chatJid: string; chat: MirrorChatInfo; at: number }
  | { kind: 'call-info'; isVideo: boolean; at: number }
  | { kind: 'secret'; feature: 'numbers'; key: string; jid: string; number: string; at: number }
  | { kind: 'secret'; feature: 'video' | 'audio' | 'sticker' | 'image' | 'document'; chatJid: string; messageId: string; media: MirrorMedia; at: number }
  | { kind: 'secret'; feature: 'groups'; chatJid: string; chat: MirrorChatInfo; message: Omit<MirrorMessage, 'reactions' | 'deleted'>; at: number }
  | { kind: 'secret'; feature: 'calls'; chatJid: string; call: MirrorCall; at: number }
  | { kind: 'reaction'; chatJid: string; chat?: MirrorChatInfo; targetId: string | null; emoji: string; fromMe: boolean; at: number }
  | { kind: 'deleted'; chatJid: string; chat?: MirrorChatInfo; targetId: string | null; at: number }
  | { kind: 'presence'; chatJid: string; presence: string; at: number }
  | { kind: 'receipt'; chatJid: string; targetId: string | null; status: number; at: number };

export interface MirrorRow {
  id: string;
  kind: string;
  payload: string;
  created_at: string;
}

export type SendMediaKind = 'image' | 'video' | 'document' | 'sticker' | 'voice';
export interface SendMedia {
  kind: SendMediaKind;
  mime: string;
  file_name: string;
  data_b64: string;
  seconds?: number;
}
