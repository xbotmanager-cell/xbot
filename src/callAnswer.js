// XBOT call auto-answer: truly answer the call and play the owner's
// song/voice INSIDE the call (video inside video calls), via the official
// WhiskeySockets `baileys-voip` package (whatsapp-rust calling stack in
// WebAssembly + node-datachannel relay). Stock Baileys alone can only
// reject; this manager accepts, plays, then hangs up.
// If voip cannot load/run, callers fall back to reject + away message
// (automation.handleCall). Group calls and group voice chats arrive
// through the same 'incoming' event (offer.isGroup / offer.groupJid).
import { Readable } from 'node:stream';
import { sessionToggle, callAnswerConfig, callAnswerActive, recordAnalytics } from './automation.js';
import { mirrorEnabled } from './xmirror.js';

let voipPromise = null;
export function loadVoip() {
  if (!voipPromise) {
    voipPromise = (async () => {
      if (!process.env.FFMPEG_PATH) {
        try {
          const ff = (await import('@ffmpeg-installer/ffmpeg')).default;
          if (ff?.path) process.env.FFMPEG_PATH = ff.path;
        } catch { /* system ffmpeg on PATH */ }
      }
      return import('baileys-voip');
    })().catch(e => { voipPromise = null; throw e; });
  }
  return voipPromise;
}

// One manager per connected session. Returns null when voip is unavailable
// (caller keeps the reject + message fallback). `getSettings` is read live
// on every call so .callanswer/.calltime changes apply immediately.
export async function attachCallAnswer({ sock, sessionId, getSettings, logger = console, voip = null }) {
  let lib = voip;
  if (!lib) {
    try { lib = await loadVoip(); }
    catch (e) { logger.error?.('callanswer voip load', e.message); return null; }
  }
  let manager;
  try { manager = lib.createCallManager(sock); }
  catch (e) { logger.error?.('callanswer manager', e.message); return null; }

  manager.on('error', e => logger.error?.('callanswer', e?.message || e));
  manager.on('incoming', async offer => {
    const settings = getSettings() || {};
    if (mirrorEnabled(settings, sessionId)) return; // Xmirror kills call-answer too
    const answer = sessionToggle(settings, sessionId, 'callanswer')
      && callAnswerActive(settings, sessionId);
    if (!answer) {
      if (sessionToggle(settings, sessionId, 'anticall')) {
        await offer.reject().catch(() => {});
        recordAnalytics('calls_rejected');
      }
      return; // otherwise let it ring on the owner's phone
    }
    const cfg = callAnswerConfig(settings, sessionId);
    try {
      const call = await offer.accept({ video: Boolean(offer.isVideo && cfg.video_b64) });
      recordAnalytics('calls_answered');
      await lib.entersState(call, lib.CallStatus.Active, 30000);
      const players = [];
      let audioPlayer = null;
      if (offer.isVideo && cfg.video_b64) {
        const video = lib.createVideoPlayer();
        call.subscribe(video);
        video.play(lib.createVideoResource(
          Readable.from(Buffer.from(cfg.video_b64, 'base64')),
          { width: 640, height: 360, fps: 15 }));
        players.push(video);
      }
      const audioBuf = cfg.song_b64
        ? Buffer.from(cfg.song_b64, 'base64')
        : (offer.isVideo && cfg.video_b64 ? Buffer.from(cfg.video_b64, 'base64') : null);
      if (audioBuf) {
        const audio = lib.createAudioPlayer();
        audioPlayer = audio;
        call.subscribe(audio);
        audio.play(lib.createAudioResource(Readable.from(audioBuf)));
        players.push(audio);
      }
      // Hang up when the song/video ends, or after 90s at most.
      const maxMs = Math.min(90000, Math.max(5000, Number(cfg.max_seconds || 90) * 1000));
      // Song ending (or max time) hangs up; the shorter cat video ending
      // must not cut the song.
      await Promise.race([
        new Promise(r => setTimeout(r, maxMs)),
        ...(audioPlayer ? [new Promise(r => audioPlayer.once(lib.AudioPlayerStatus?.Idle || 'idle', r))] : []),
      ]).catch(() => {});
      await call.hangup().catch(() => {});
    } catch (e) {
      logger.error?.('callanswer accept/play', e.message);
      await offer.reject().catch(() => {});
    }
  });
  return manager;
}
