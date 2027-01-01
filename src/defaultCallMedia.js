// Default call-answer media, embedded in the repo as base64 (same pattern
// as assets/xbot.webp.b64 so it survives the GitHub push):
//   song  — "Someone You Loved" (owner-supplied file), first 90s,
//           mono 48kHz Opus ~513 KB. Played INSIDE answered calls.
//   video — Mixkit free stock "Cute gray cat with dark glasses dancing"
//           (https://mixkit.co/free-stock-video/discover/cat-dancing/),
//           looped to 56s, 480x270, ~475 KB. Shown in video calls.
// Any user can replace either for their own number with .setcallsong /
// .setcallvideo, and restore the default with .setcallsong default.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const assetsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
const cache = {};

function loadB64(file) {
  if (file in cache) return cache[file];
  try {
    cache[file] = fs.readFileSync(path.join(assetsDir, file), 'utf8').replace(/\s+/g, '');
  } catch { cache[file] = null; }
  return cache[file];
}

export const defaultCallSong = () => {
  const b64 = loadB64('default-call-song.ogg.b64');
  return b64 ? { song_b64: b64, song_mime: 'audio/ogg; codecs=opus', song_ptt: false, song_default: true } : {};
};
export const defaultCallVideo = () => {
  const b64 = loadB64('default-call-video.mp4.b64');
  return b64 ? { video_b64: b64, video_mime: 'video/mp4', video_default: true } : {};
};
