// XBOT media engine: yt-dlp downloads, ffmpeg conversions, screenshots.
//
// Render-friendly: ffmpeg ships inside node_modules (@ffmpeg-installer/ffmpeg,
// no postinstall download). yt-dlp is the official standalone Linux binary,
// fetched once from GitHub releases into the temp dir on first use (no Python
// needed) and cached for the life of the instance. Env overrides:
//   YTDLP_PATH, FFMPEG_PATH, YTDLP_NO_CHECK_CERTIFICATES=1 (proxied networks)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const BIN_DIR = path.join(os.tmpdir(), 'xbot-bin');
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
export const MAX_DOWNLOAD_MB = 50;

// ---------- message unwrapping (view-once, ephemeral, captions) ----------
const WRAPPERS = ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension',
  'ephemeralMessage', 'documentWithCaptionMessage', 'editedMessage'];
export function unwrapMessage(message) {
  let node = message;
  for (let depth = 0; depth < 6 && node; depth += 1) {
    const key = WRAPPERS.find(k => node[k]?.message);
    if (!key) break;
    node = node[key].message;
  }
  return node || null;
}
export function isViewOnce(message) {
  let node = message;
  for (let depth = 0; depth < 6 && node; depth += 1) {
    if (node.viewOnceMessage || node.viewOnceMessageV2 || node.viewOnceMessageV2Extension) return true;
    const key = WRAPPERS.find(k => node[k]?.message);
    if (!key) break;
    node = node[key].message;
  }
  const inner = unwrapMessage(message);
  return Boolean(inner?.imageMessage?.viewOnce || inner?.videoMessage?.viewOnce || inner?.audioMessage?.viewOnce);
}
export function findMedia(message) {
  const inner = unwrapMessage(message);
  if (!inner) return null;
  for (const type of ['imageMessage', 'videoMessage', 'stickerMessage', 'audioMessage', 'documentMessage']) {
    if (inner[type]) return { type, data: inner[type], viewOnce: isViewOnce(message) };
  }
  return null;
}

// ---------- URL safety ----------
export function safeHttpUrl(text) {
  const match = String(text || '').match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  try {
    const url = new URL(match[0].replace(/[),.]+$/, ''));
    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return null;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return null;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return null;
    if (host === '::1' || host.startsWith('[')) return null;
    return url.toString();
  } catch { return null; }
}
export const hostOf = url => { try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return ''; } };

// ---------- binaries ----------
let ffmpegCache;
export async function ffmpegPath() {
  if (ffmpegCache !== undefined) return ffmpegCache;
  if (process.env.FFMPEG_PATH) { ffmpegCache = process.env.FFMPEG_PATH; return ffmpegCache; }
  try {
    const mod = await import('@ffmpeg-installer/ffmpeg');
    ffmpegCache = mod.default?.path || mod.path || 'ffmpeg';
  } catch { ffmpegCache = 'ffmpeg'; }
  return ffmpegCache;
}

let ytdlpPromise;
export function ensureYtDlp() {
  if (process.env.YTDLP_PATH) return Promise.resolve(process.env.YTDLP_PATH);
  if (!ytdlpPromise) {
    ytdlpPromise = (async () => {
      const target = path.join(BIN_DIR, 'yt-dlp');
      if (fs.existsSync(target)) return target;
      // A system yt-dlp (local dev / custom image) wins over downloading.
      const system = await runProcess('yt-dlp', ['--version'], { timeoutMs: 10000 })
        .then(() => 'yt-dlp').catch(() => null);
      if (system) return system;
      fs.mkdirSync(BIN_DIR, { recursive: true });
      const res = await fetch(YTDLP_URL, { signal: AbortSignal.timeout(180000) });
      if (!res.ok) throw new Error(`Could not download yt-dlp (HTTP ${res.status}).`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000000 || buf[0] !== 0x7f || buf[1] !== 0x45) {
        throw new Error('Downloaded yt-dlp binary looks invalid.');
      }
      const tmp = `${target}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, buf, { mode: 0o755 });
      fs.renameSync(tmp, target);
      return target;
    })().catch(err => { ytdlpPromise = undefined; throw err; });
  }
  return ytdlpPromise;
}

// ---------- process runner (no shell, capped output, timeout) ----------
// At most 2 heavy jobs (downloads/conversions) at once per instance.
let activeJobs = 0;
const jobQueue = [];
async function withJobSlot(fn) {
  if (activeJobs >= 2) await new Promise(resolve => jobQueue.push(resolve));
  activeJobs += 1;
  try { return await fn(); }
  finally { activeJobs -= 1; jobQueue.shift()?.(); }
}
export function runProcess(bin, args, { timeoutMs = 120000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Timed out. Try a shorter video.')); }, timeoutMs);
    child.stdout.on('data', d => { stdout = (stdout + d).slice(-200000); });
    child.stderr.on('data', d => { stderr = (stderr + d).slice(-20000); });
    child.on('error', err => { clearTimeout(timer); reject(err); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(Object.assign(new Error(lastErrorLine(stderr) || `${path.basename(bin)} exited with code ${code}`), { stderr, code }));
    });
  });
}
const lastErrorLine = text => String(text || '').split('\n').map(s => s.trim())
  .filter(s => s && !/^WARNING/i.test(s)).at(-1)?.replace(/^ERROR:\s*/i, '').slice(0, 300);

// Friendly, honest download errors (never a fake success).
export function friendlyDownloadError(err) {
  const raw = `${err?.stderr || ''} ${err?.message || err || ''}`;
  if (/timed out/i.test(raw)) return 'Download timed out. Try a shorter video.';
  if (/sign in|login|cookies|private|age.?restrict|confirm your age/i.test(raw)) {
    return 'That post is private or needs login. Send a public link.';
  }
  if (/unavailable|removed|not found|404|does not exist/i.test(raw)) return 'That video is unavailable or was removed.';
  if (/larger than|max-filesize|file is larger/i.test(raw)) return `That file is bigger than ${MAX_DOWNLOAD_MB} MB. Try the audio version.`;
  if (/unsupported url|no suitable extractor/i.test(raw)) return 'That link is not supported. Send a TikTok, Instagram, Facebook, X or YouTube link.';
  if (/certificate|ssl/i.test(raw)) return 'Network certificate error while downloading. Try again later.';
  return `Download failed: ${lastErrorLine(raw) || 'unknown error'}`;
}

// ---------- yt-dlp ----------
function ytdlpBaseArgs() {
  const args = ['--no-playlist', '--no-warnings', '--socket-timeout', '30', '--retries', '2'];
  if (process.env.YTDLP_NO_CHECK_CERTIFICATES === '1') args.push('--no-check-certificates');
  return args;
}
export async function searchYouTube(query, limit = 5) {
  const bin = await ensureYtDlp();
  const { stdout } = await withJobSlot(() => runProcess(bin, [
    ...ytdlpBaseArgs(), '--skip-download',
    '--print', '%(.{id,title,duration,uploader})j',
    `ytsearch${limit}:${query}`,
  ], { timeoutMs: 90000 }));
  return stdout.split('\n').map(s => s.trim()).filter(Boolean).map(line => {
    try {
      const d = JSON.parse(line);
      return { id: d.id, title: d.title || 'Untitled', duration: Number(d.duration) || null,
        uploader: d.uploader || '', url: `https://www.youtube.com/watch?v=${d.id}` };
    } catch { return null; }
  }).filter(Boolean);
}

export async function downloadWithYtDlp(target, { audioOnly = false, maxMb = MAX_DOWNLOAD_MB } = {}) {
  const bin = await ensureYtDlp();
  const ffmpeg = await ffmpegPath();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xbot-dl-'));
  try {
    const format = audioOnly
      ? 'bestaudio[ext=m4a]/bestaudio/best'
      : `bv*[height<=720][ext=mp4]+ba[ext=m4a]/b[height<=720][ext=mp4]/bv*[height<=720]+ba/b[height<=720]/b`;
    const args = [
      ...ytdlpBaseArgs(),
      '-f', format,
      '--max-filesize', `${maxMb}M`,
      '--ffmpeg-location', ffmpeg,
      ...(audioOnly
        ? ['-x', '--audio-format', 'mp3', '--audio-quality', '128K']
        : ['--merge-output-format', 'mp4']),
      '--no-simulate',
      '--print', 'title:%(title)s',
      '--print', 'after_move:filepath:%(filepath)s',
      '-o', path.join(dir, 'media.%(ext)s'),
      target,
    ];
    const { stdout } = await withJobSlot(() => runProcess(bin, args, { timeoutMs: 240000 }));
    const title = stdout.match(/^title:(.+)$/m)?.[1]?.trim() || 'Download';
    const printed = stdout.match(/^filepath:(.+)$/m)?.[1]?.trim();
    const file = printed && fs.existsSync(printed)
      ? printed
      : fs.readdirSync(dir).map(f => path.join(dir, f)).find(f => fs.statSync(f).size > 0);
    if (!file) throw new Error('Download finished but no file was produced. It may be larger than the size limit.');
    const buffer = fs.readFileSync(file);
    if (!buffer.length) throw new Error('Downloaded file is empty.');
    if (buffer.length > maxMb * 1024 * 1024) {
      throw new Error(`That file is ${Math.round(buffer.length / 1048576)} MB, bigger than the ${maxMb} MB limit. Try the audio version.`);
    }
    const ext = path.extname(file).slice(1).toLowerCase() || (audioOnly ? 'mp3' : 'mp4');
    return { buffer, title: title.slice(0, 120), ext, sizeMb: buffer.length / 1048576 };
  } catch (err) {
    throw new Error(friendlyDownloadError(err));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// ---------- ffmpeg conversions ----------
export function sniffExt(buf) {
  if (!buf?.length) return 'bin';
  const head = buf.subarray(0, 16);
  if (head.subarray(4, 8).toString() === 'ftyp') return 'mp4';
  if (head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (head.subarray(0, 4).toString() === 'RIFF') return 'wav';
  if (head.subarray(0, 3).toString() === 'GIF') return 'gif';
  if (head[0] === 0x89 && head[1] === 0x50) return 'png';
  if (head[0] === 0xff && head[1] === 0xd8) return 'jpg';
  if (head.subarray(0, 4).toString() === 'OggS') return 'ogg';
  if (head.subarray(0, 3).toString() === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)) return 'mp3';
  if (head.subarray(0, 4).toString('hex') === '1a45dfa3') return 'webm';
  return 'bin';
}
// buildArgs(inputPath, outputPath) -> ffmpeg args (without -y).
export async function convertMedia(buffer, outputExt, buildArgs, { timeoutMs = 120000 } = {}) {
  const ffmpeg = await ffmpegPath();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xbot-conv-'));
  const input = path.join(dir, `in.${sniffExt(buffer)}`);
  const output = path.join(dir, `out.${outputExt}`);
  try {
    fs.writeFileSync(input, buffer);
    await withJobSlot(() => runProcess(ffmpeg,
      ['-hide_banner', '-loglevel', 'error', '-y', ...buildArgs(input, output)], { timeoutMs }));
    const out = fs.readFileSync(output);
    if (out.length < 100) throw new Error('Conversion produced no usable media (too short?).');
    return out;
  } catch (err) {
    throw new Error(`Conversion failed: ${lastErrorLine(err.stderr || err.message) || 'unsupported media'}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export const VOICE_EFFECTS = {
  bass: 'equalizer=f=54:width_type=o:width=2:g=20',
  blown: 'equalizer=f=54:width_type=o:width=2:g=25,volume=2,alimiter=limit=0.95',
  deep: 'aresample=44100,asetrate=44100*0.7,aresample=44100',
  earrape: 'volume=10,alimiter=limit=0.95',
  fast: 'atempo=1.5',
  fat: 'aresample=44100,asetrate=44100*0.6,aresample=44100,atempo=1.4',
  nightcore: 'aresample=44100,asetrate=44100*1.25,aresample=44100',
  audioreverse: 'areverse',
  robot: 'aresample=44100,asetrate=44100*0.85,aresample=44100,aecho=0.8:0.9:60:0.4',
  slow: 'atempo=0.7',
  smooth: 'lowpass=f=3000,dynaudnorm',
  squirrel: 'aresample=44100,asetrate=44100*1.8,aresample=44100',
};

// ---------- website screenshot (thum.io, mShots fallback) ----------
export async function screenshotWebsite(url) {
  const targets = [
    `https://image.thum.io/get/width/1000/${url}`,
    `https://s.wordpress.com/mshots/v1/${encodeURIComponent(url)}?w=1000`,
  ];
  let lastErr;
  for (const target of targets) {
    try {
      const res = await fetch(target, { signal: AbortSignal.timeout(60000), headers: { 'User-Agent': 'XBOT/1.0' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buffer = Buffer.from(await res.arrayBuffer());
      if (buffer.length < 2000 || !['png', 'jpg', 'webp'].includes(sniffExt(buffer))) {
        throw new Error('Screenshot service returned no image.');
      }
      return buffer;
    } catch (err) { lastErr = err; }
  }
  throw new Error(`Screenshot failed: ${lastErr?.message || 'service unavailable'}. Try again in a moment.`);
}

export const fmtDuration = seconds => {
  if (!seconds && seconds !== 0) return '';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
    : `${m}:${String(sec).padStart(2, '0')}`;
};
