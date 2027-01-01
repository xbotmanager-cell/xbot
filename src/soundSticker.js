// XBOT native WhatsApp sound stickers.
//
// A sound sticker is two separately uploaded media files linked in one
// protobuf message:
//   Message.audioStickerMessage (field 134, FutureProofMessage)
//     -> Message.stickerMessage
//          -> StickerMessage.audioMessage (field 26, AudioMessage)
// Stock Baileys 7.3 already speaks this: sendMessage(jid,
// { sticker: webpBuffer, sound: oggOpusBuffer, isAnimated: true }) uploads
// both files, puts the audioMessage inside the stickerMessage and wraps it
// in audioStickerMessage (lib/Utils/sticker-sound.js). No proto patch and
// no third-party package needed.
//
// What Baileys does NOT do is the sticker EXIF: WhatsApp clients look for
// a WebP EXIF chunk carrying TIFF tag 0x5741 ("WA") with JSON metadata
// including "sound-sha256" (base64 SHA-256 of the unencrypted Ogg/Opus),
// which links the sticker image to its sound. addSoundStickerExif() below
// writes that chunk cleanly (standard WhatsApp sticker EXIF layout).
import crypto from 'node:crypto';
import { convertMedia } from './downloaders.js';

export const SOUND_STICKER_MAX_SECONDS = 10;
export const SOUND_STICKER_MAX_STICKER_BYTES = 950000;
export const SOUND_STICKER_MAX_SOUND_BYTES = 1000000; // Baileys/WA Web limit

// Same check as WA Web / Baileys isAnimatedWebp: RIFF/WEBP, first chunk
// VP8X, animation bit (0x02) set in the VP8X flags byte (offset 20).
export function isAnimatedWebp(buffer) {
  return Buffer.isBuffer(buffer) && buffer.length >= 21
    && buffer.toString('latin1', 0, 4) === 'RIFF'
    && buffer.toString('latin1', 8, 12) === 'WEBP'
    && buffer.toString('latin1', 12, 16) === 'VP8X'
    && (buffer[20] & 0x02) !== 0;
}

export const isOggOpus = buffer => Buffer.isBuffer(buffer)
  && buffer.toString('latin1', 0, 4) === 'OggS'
  && buffer.subarray(0, 512).includes('OpusHead');

// Split a WebP into its RIFF chunks: [{ type, data }] (data without padding).
function webpChunks(webp) {
  const chunks = [];
  let offset = 12;
  while (offset + 8 <= webp.length) {
    const type = webp.toString('latin1', offset, offset + 4);
    const size = webp.readUInt32LE(offset + 4);
    const data = webp.subarray(offset + 8, offset + 8 + size);
    if (data.length < size) break; // truncated chunk: stop, keep what we have
    chunks.push({ type, data: Buffer.from(data) });
    offset += 8 + size + (size % 2);
  }
  return chunks;
}

function riffChunk(type, data) {
  const head = Buffer.alloc(8);
  head.write(type, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return data.length % 2
    ? Buffer.concat([head, data, Buffer.from([0])])
    : Buffer.concat([head, data]);
}

const u24le = n => Buffer.from([n & 0xff, (n >> 8) & 0xff, (n >> 16) & 0xff]);

// Wrap a still WebP (VP8/VP8L, e.g. a looped image whose identical frames
// ffmpeg collapsed) as a 1-frame animated WebP: VP8X + ANIM + ANMF around
// the original frame chunk(s). WhatsApp sound stickers must be animated.
export function wrapAsAnimatedWebp(webp, { width = 512, height = 512, durationMs = 2000 } = {}) {
  if (isAnimatedWebp(webp)) return webp;
  if (!Buffer.isBuffer(webp) || webp.toString('latin1', 0, 4) !== 'RIFF'
    || webp.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('Sticker must be a WebP image.');
  }
  const chunks = webpChunks(webp);
  const frame = chunks.filter(c => ['ALPH', 'VP8 ', 'VP8L'].includes(c.type));
  if (!frame.length) throw new Error('Sticker WebP has no image frame.');
  const vp8x = chunks.find(c => c.type === 'VP8X');
  const canvasW = vp8x ? vp8x.data.readUIntLE(4, 3) + 1 : width;
  const canvasH = vp8x ? vp8x.data.readUIntLE(7, 3) + 1 : height;
  const flags = 0x02 | (frame.some(c => c.type === 'ALPH') ? 0x10 : 0); // anim (+alpha)
  const vp8xData = Buffer.concat([
    Buffer.from([flags, 0, 0, 0]), u24le(canvasW - 1), u24le(canvasH - 1),
  ]);
  const animData = Buffer.alloc(6); // background color + loop count 0 = forever
  const anmfData = Buffer.concat([
    u24le(0), u24le(0), u24le(canvasW - 1), u24le(canvasH - 1),
    u24le(durationMs), Buffer.from([0]),
    ...frame.map(c => riffChunk(c.type, c.data)),
  ]);
  const body = Buffer.concat([
    Buffer.from('WEBP', 'latin1'),
    riffChunk('VP8X', vp8xData), riffChunk('ANIM', animData), riffChunk('ANMF', anmfData),
  ]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'latin1');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

// WhatsApp sticker EXIF payload: little-endian TIFF header, one IFD entry,
// tag 0x5741, type 7 (undefined), value = JSON metadata bytes.
function stickerExifPayload(json) {
  const jsonBuf = Buffer.from(json, 'utf8');
  const head = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, // "II*\0" little-endian TIFF
    0x08, 0x00, 0x00, 0x00, // IFD offset = 8
    0x01, 0x00, // one entry
    0x41, 0x57, // tag 0x5741 ("WA") little-endian
    0x07, 0x00, // type 7 (undefined)
  ]);
  const count = Buffer.alloc(4);
  count.writeUInt32LE(jsonBuf.length, 0);
  const valueOffset = Buffer.from([0x16, 0x00, 0x00, 0x00]); // 22 = right after header
  return Buffer.concat([head, count, valueOffset, jsonBuf]);
}

// Return a copy of the animated WebP carrying sound-sticker EXIF metadata
// (pack name/publisher/emojis + sound-sha256). Any existing EXIF chunk is
// replaced; the VP8X EXIF feature bit (0x08) is set; RIFF size is fixed.
export function addSoundStickerExif(webp, sound, {
  packName = 'XBOT', publisher = 'MICKNELLA', emojis = ['🔊'],
} = {}) {
  if (!isAnimatedWebp(webp)) throw new Error('Sticker must be an animated 512x512 WebP.');
  if (!isOggOpus(sound)) throw new Error('Sticker sound must be Ogg Opus audio.');
  const soundSha256 = crypto.createHash('sha256').update(sound).digest('base64');
  const json = JSON.stringify({
    'sticker-pack-id': `xbot-sound-${crypto.createHash('sha256').update(sound).digest('hex').slice(0, 16)}`,
    'sticker-pack-name': packName,
    'sticker-pack-publisher': publisher,
    emojis,
    'sound-sha256': soundSha256,
  });
  const chunks = webpChunks(webp).filter(c => c.type !== 'EXIF');
  if (!chunks.length || chunks[0].type !== 'VP8X') {
    throw new Error('Sticker WebP is missing its VP8X header.');
  }
  chunks[0].data[4] |= 0x08; // VP8X flags: EXIF present (data[4] == file offset 20)
  const body = Buffer.concat([
    Buffer.from('WEBP', 'latin1'),
    ...chunks.map(c => riffChunk(c.type, c.data)),
    riffChunk('EXIF', stickerExifPayload(json)),
  ]);
  const riff = Buffer.alloc(8);
  riff.write('RIFF', 0, 'latin1');
  riff.writeUInt32LE(body.length, 4);
  return Buffer.concat([riff, body]);
}

// Parse the sound-sticker EXIF JSON back out of a WebP (tests/diagnostics).
export function readSoundStickerExif(webp) {
  if (!Buffer.isBuffer(webp) || webp.toString('latin1', 0, 4) !== 'RIFF') return null;
  const exif = webpChunks(webp).find(c => c.type === 'EXIF');
  if (!exif || exif.data.length < 22) return null;
  const d = exif.data;
  if (d[0] !== 0x49 || d[1] !== 0x49 || d.readUInt16LE(10) !== 0x5741) return null;
  const count = d.readUInt32LE(14);
  const offset = d.readUInt32LE(18);
  try { return JSON.parse(d.subarray(offset, offset + count).toString('utf8')); }
  catch { return null; }
}

const SQUARE_512 = fps =>
  `scale=512:512:force_original_aspect_ratio=increase,crop=512:512,fps=${fps}`;
// Quality/fps stepdown so the animated WebP stays under WhatsApp's ceiling.
const STICKER_ATTEMPTS = [
  { fps: 15, quality: 70 }, { fps: 12, quality: 55 },
  { fps: 10, quality: 40 }, { fps: 8, quality: 30 },
];

async function stickerWebp(source, { fromImage, convert, sound, packName, publisher }) {
  let last = null;
  for (const { fps, quality } of STICKER_ATTEMPTS) {
    const webp = await convert(source, 'webp', (input, output) => [
      ...(fromImage ? ['-loop', '1'] : []),
      '-i', input,
      '-t', String(fromImage ? 2 : SOUND_STICKER_MAX_SECONDS),
      '-vf', SQUARE_512(fps),
      '-codec:v', 'libwebp_anim', '-loop', '0', '-quality', String(quality),
      '-an', output,
    ]);
    const animated = wrapAsAnimatedWebp(webp,
      { durationMs: (fromImage ? 2 : SOUND_STICKER_MAX_SECONDS) * 1000 });
    last = addSoundStickerExif(animated, sound, { packName, publisher });
    if (last.length <= SOUND_STICKER_MAX_STICKER_BYTES) return last;
  }
  if (last && last.length <= SOUND_STICKER_MAX_STICKER_BYTES * 1.1) return last;
  throw new Error('That clip is too detailed for a sound sticker (WebP over 950 KB). Try a shorter clip.');
}

async function soundOgg(source, convert) {
  let ogg;
  try {
    ogg = await convert(source, 'ogg', (input, output) => [
      '-i', input, '-t', String(SOUND_STICKER_MAX_SECONDS),
      '-vn', '-map', '0:a:0',
      '-codec:a', 'libopus', '-b:a', '48k', '-ar', '48000', '-ac', '1',
      output,
    ]);
  } catch (err) {
    if (/matches no streams|stream map|does not contain any stream|no audio|trailing '\?'/i.test(err.message || '')) {
      throw new Error('That media has no sound track. Send a video with sound, or an image plus audio.');
    }
    throw err;
  }
  if (!isOggOpus(ogg)) throw new Error('Could not make Ogg Opus sound from that media.');
  if (ogg.length > SOUND_STICKER_MAX_SOUND_BYTES) {
    throw new Error('Sticker sound is over 1 MB. Try a shorter clip.');
  }
  return ogg;
}

// Build a native sound sticker from either:
//   { video }          — animated WebP from the video + its own audio track
//   { image, audio }   — image looped as animated WebP + the given audio
// Returns { sticker, sound, isAnimated: true } ready for
// sock.sendMessage(jid, { sticker, sound, isAnimated }).
export async function makeSoundSticker({ video, image, audio } = {}, {
  convert = convertMedia, packName = 'XBOT', publisher = 'MICKNELLA',
} = {}) {
  if (video?.length) {
    const sound = await soundOgg(video, convert);
    const sticker = await stickerWebp(video, { fromImage: false, convert, sound, packName, publisher });
    return { sticker, sound, isAnimated: true };
  }
  if (image?.length && audio?.length) {
    const sound = await soundOgg(audio, convert);
    const sticker = await stickerWebp(image, { fromImage: true, convert, sound, packName, publisher });
    return { sticker, sound, isAnimated: true };
  }
  throw new Error('Quote a video with sound, or send an image quoting an audio.');
}
