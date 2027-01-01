// XBOT smart commands: AI image/voice/memory, status saver, shop, PDF, OCR,
// background remover, QR menu, poll templates, birthdays, live scores, movie
// search, voice translate, sticker packs, group stats, channel scheduling,
// file converter, group link checker, bug-protection menu.
// Every name/function is unique. External services are free/keyless where
// possible (Pollinations, ESPN, Wikipedia, Google TTS); Groq (whisper/vision/
// chat) uses the owner's GROQ_API_KEY. Failures reply with a clear error.
import crypto from 'node:crypto';
import { convertMedia, findMedia, safeHttpUrl, hostOf, sniffExt } from './downloaders.js';
import { GROUP_FEATURES, groupToggle, parseWhen } from './automation.js';

// ---------- status cache (ephemeral: latest statuses seen by this service) ----------
// Media is downloaded ON ARRIVAL (download hook injected by sessions):
// after a status is deleted/expired the bytes are gone from WhatsApp, so
// .savestatus and antidelete must already hold them.
export const statusCache = new Map(); // participantNumber -> [{msg, at, type, buffer, downloadPromise}]
export function cacheStatusMessage(msg, download) {
  if (msg?.key?.remoteJid !== 'status@broadcast' || msg.key.fromMe) return false;
  const media = findMedia(msg.message);
  if (!media) return false;
  const who = String(msg.key.participant || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!who) return false;
  const entry = { msg, at: Date.now(), type: media.type, buffer: null, downloadPromise: null };
  if (typeof download === 'function' && Number(media.data.fileLength || 0) <= 25 * 1024 * 1024) {
    entry.downloadPromise = Promise.resolve().then(() => download(msg))
      .then(buf => { entry.buffer = buf?.length ? Buffer.from(buf) : null; return entry.buffer; })
      .catch(() => null);
  }
  const list = statusCache.get(who) || [];
  list.push(entry);
  statusCache.set(who, list.slice(-5));
  if (statusCache.size > 500) statusCache.delete(statusCache.keys().next().value);
  return true;
}

// ---------- PDF maker (no deps: hand-built PDF, text or JPEG image) ----------
const pdfEsc = s => String(s).replace(/[\\()]/g, c => `\\${c}`).replace(/[^\x20-\x7E]/g, '?');
export function makeTextPdf(title, text) {
  const wrap = (s, n = 88) => {
    const out = [];
    for (const para of String(s).split('\n')) {
      let line = '';
      for (const w of para.split(/\s+/)) {
        if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; }
        else line = (line + ' ' + w).trim();
      }
      out.push(line);
    }
    return out;
  };
  const lines = [...wrap(title, 60).map(l => ({ l, size: 18 })), { l: '', size: 12 },
    ...wrap(text).map(l => ({ l, size: 12 }))];
  const pages = [];
  for (let i = 0; i < lines.length; i += 42) pages.push(lines.slice(i, i + 42));
  const objects = [];
  const add = body => { objects.push(body); return objects.length; };
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (const page of pages) {
    let y = 800;
    const stream = page.map(({ l, size }) => {
      y -= size + 8;
      return l ? `BT /F1 ${size} Tf 48 ${y} Td (${pdfEsc(l)}) Tj ET` : '';
    }).filter(Boolean).join('\n');
    const contentId = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> >>`));
  }
  const pagesId = add(`<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`);
  const catalogId = add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`);
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body.replaceAll('PAGES_ID', `${pagesId} 0 R`)}\nendobj\n`;
  });
  const xrefAt = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}
export async function makeImagePdf(jpegBuffer) {
  const sharp = (await import('sharp')).default;
  const meta = await sharp(jpegBuffer).metadata();
  const w = meta.width || 595; const ht = meta.height || 842;
  const objects = [
    `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${ht} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBuffer.length} >>`,
  ];
  const stream = `q ${w} 0 0 ${ht} 0 0 cm /Im1 Do Q`;
  objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  objects.push(`<< /Type /Page /Parent 4 0 R /MediaBox [0 0 ${w} ${ht}] /Contents 2 0 R /Resources << /XObject << /Im1 1 0 R >> >> >>`);
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push('<< /Type /Catalog /Pages 4 0 R >>');
  const chunks = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets = [0];
  let size = chunks[0].length;
  objects.forEach((body, i) => {
    offsets.push(size);
    const head = Buffer.from(`${i + 1} 0 obj\n${body}\n`, 'latin1');
    chunks.push(head); size += head.length;
    if (i === 0) {
      const s = Buffer.from('stream\n', 'latin1');
      const e = Buffer.from('\nendstream\nendobj\n', 'latin1');
      chunks.push(s, jpegBuffer, e);
      size += s.length + jpegBuffer.length + e.length;
    } else {
      const tail = Buffer.from('endobj\n', 'latin1');
      chunks.push(tail); size += tail.length;
    }
  });
  let tail = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) tail += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  tail += `trailer\n<< /Size ${objects.length + 1} /Root 5 0 R >>\nstartxref\n${size}\n%%EOF`;
  chunks.push(Buffer.from(tail, 'latin1'));
  return Buffer.concat(chunks);
}

// ---------- background remover (border flood-fill -> transparent PNG) ----------
export async function removeBackground(buffer, tolerance = 42) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: ht, channels } = info;
  const px = (x, y) => (y * w + x) * channels;
  const corners = [[0, 0], [w - 1, 0], [0, ht - 1], [w - 1, ht - 1]].map(([x, y]) => {
    const i = px(x, y); return [data[i], data[i + 1], data[i + 2]];
  });
  const bg = [0, 1, 2].map(c => Math.round(corners.reduce((s, v) => s + v[c], 0) / 4));
  const isBg = (x, y) => {
    const i = px(x, y);
    return Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]) <= tolerance * 3;
  };
  const seen = new Uint8Array(w * ht);
  const stack = [];
  for (let x = 0; x < w; x++) { stack.push([x, 0], [x, ht - 1]); }
  for (let y = 0; y < ht; y++) { stack.push([0, y], [w - 1, y]); }
  let removed = 0;
  while (stack.length) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= w || y >= ht || seen[y * w + x]) continue;
    seen[y * w + x] = 1;
    if (!isBg(x, y)) continue;
    data[px(x, y) + 3] = 0;
    removed++;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  const png = await sharp(data, { raw: { width: w, height: ht, channels } }).png().toBuffer();
  return { png, removedRatio: removed / (w * ht) };
}

export function parseBirthday(text) {
  const m = String(text || '').trim().match(/^(.+?)\s+(\d{1,2})[/\-.](\d{1,2})(?:[/\-.](\d{4}))?$/);
  if (!m) return null;
  const day = Number(m[2]); const month = Number(m[3]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return { name: m[1].trim().slice(0, 60), day, month, year: m[4] ? Number(m[4]) : null };
}

export function registerSmartCommands(def, h) {
  const {
    reply, usage, fail, box, treeBox, send, setting, saveSetting, prefixOf,
    botName, askGroq, fetchJson, userPart, isOwner, requireOwner, groupMeta,
    quotedOf, mediaOf, quotedBuffer, isGroup,
  } = h;
  const txt = ctx => (ctx.argText || '').trim();
  const enc = encodeURIComponent;
  const groqKey = ctx => ctx.groqApiKey || setting(ctx, 'groqApiKey') || process.env.GROQ_API_KEY;

  async function fetchBuffer(url, opts = {}, ms = 60000) {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(ms), headers: { 'User-Agent': 'XBOT/1.0', ...(opts.headers || {}) } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { buffer: Buffer.from(await res.arrayBuffer()), contentType: res.headers.get('content-type') || '' };
  }

  // ---------- AI image (Pollinations, free, no key) ----------
  def('AI', 'imagine', 'Generate an AI image from a description', 'imagine <description>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'imagine a lion in the savanna at sunset');
    await reply(ctx, '🎨 Generating your image…');
    const prompt = txt(ctx).slice(0, 500);
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const seed = Math.floor(Math.random() * 1e9);
        const { buffer, contentType } = await fetchBuffer(
          `https://image.pollinations.ai/prompt/${enc(prompt)}?width=1024&height=1024&nologo=true&seed=${seed}`, {}, 90000);
        const isImage = contentType.startsWith('image/')
          || (buffer[0] === 0xff && buffer[1] === 0xd8) || buffer.subarray(0, 4).toString('latin1') === '\x89PNG';
        if (!isImage || buffer.length < 5000) throw new Error('image service returned no image');
        return send(ctx, { image: buffer, caption: `🎨 ${prompt}\n${botName(ctx)} AI` });
      } catch (e) { lastErr = e; }
    }
    return fail(ctx, `AI image failed (${lastErr?.message || 'service busy'}). Try again in a moment.`);
  }, ['aiimage', 'draw']);

  // ---------- voice: transcribe (Groq Whisper) + TTS (Google, free) ----------
  async function transcribe(ctx, buffer) {
    if (typeof ctx.transcribeAudio === 'function') return ctx.transcribeAudio(buffer);
    const key = groqKey(ctx);
    if (!key) throw new Error('Voice AI is not set up yet. The owner must add GROQ_API_KEY.');
    const form = new FormData();
    form.append('file', new Blob([buffer], { type: 'audio/ogg' }), 'voice.ogg');
    form.append('model', setting(ctx, 'whisperModel') || process.env.WHISPER_MODEL || 'whisper-large-v3-turbo');
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form,
      signal: AbortSignal.timeout(60000),
    });
    if (!res.ok) throw new Error(`Transcription failed (HTTP ${res.status}).`);
    const data = await res.json();
    if (!data.text?.trim()) throw new Error('Could not hear any words in that voice note.');
    return data.text.trim();
  }
  async function ttsVoice(ctx, text, lang = 'en') {
    if (typeof ctx.ttsAudio === 'function') return ctx.ttsAudio(text, lang);
    const clean = String(text).replace(/[*_#>`]/g, '').slice(0, 600);
    const chunks = [];
    let rest = clean;
    while (rest.length) {
      let cut = rest.slice(0, 180);
      if (rest.length > 180) cut = cut.slice(0, Math.max(40, cut.lastIndexOf(' ')));
      chunks.push(cut.trim());
      rest = rest.slice(cut.length).trim();
    }
    const parts = [];
    for (const chunk of chunks.filter(Boolean)) {
      const { buffer } = await fetchBuffer(
        `https://translate.google.com/translate_tts?ie=UTF-8&q=${enc(chunk)}&tl=${enc(lang)}&client=tw-ob`,
        { headers: { 'User-Agent': 'Mozilla/5.0' } }, 30000);
      if (buffer.length < 500) throw new Error('TTS returned no audio');
      parts.push(buffer);
    }
    const mp3 = Buffer.concat(parts);
    try {
      const ogg = await convertMedia(mp3, 'ogg',
        (input, output) => ['-i', input, '-vn', '-codec:a', 'libopus', '-b:a', '64k', output]);
      return { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true };
    } catch { return { audio: mp3, mimetype: 'audio/mpeg', ptt: false }; }
  }
  async function quotedVoice(ctx, hint) {
    return quotedBuffer(ctx, ['audioMessage', 'documentMessage'], hint);
  }
  def('AI', 'voiceai', 'Quote a voice note: AI listens and replies with voice', 'voiceai (quote a voice note)', async ctx => {
    const buf = await quotedVoice(ctx, 'Quote a voice note, then send .voiceai');
    if (!buf) return;
    try {
      const heard = await transcribe(ctx, buf);
      const answer = await askGroq(ctx,
        'You are XBOT AI voice assistant. Answer the spoken message clearly in the same language (Swahili or English). Keep it short, it will be read aloud. No markdown.',
        heard);
      if (!answer) return;
      await reply(ctx, `🎙️ You said: ${heard}\n\n🤖 ${answer.slice(0, 1500)}`);
      const lang = /\b(habari|asante|naomba|tafadhali|sema|nini|kwa|yako)\b/i.test(heard + answer) ? 'sw' : 'en';
      const voice = await ttsVoice(ctx, answer, lang).catch(() => null);
      if (voice) return send(ctx, voice);
    } catch (e) { return fail(ctx, e.message); }
  });
  def('AI', 'translatevoice', 'Quote a voice note and hear it in another language', 'translatevoice <lang> (quote a voice note)', async ctx => {
    const lang = (ctx.args[0] || 'en').toLowerCase();
    const buf = await quotedVoice(ctx, 'Quote a voice note, then send .translatevoice en (or sw, fr, ar…)');
    if (!buf) return;
    try {
      const heard = await transcribe(ctx, buf);
      const translated = await askGroq(ctx,
        `Translate the text into language code "${lang}". Return ONLY the translation, no explanation.`, heard);
      if (!translated) return;
      await reply(ctx, `🎙️ ${heard}\n\n🌐 ${translated.slice(0, 1500)}`);
      const voice = await ttsVoice(ctx, translated, lang).catch(() => null);
      if (voice) return send(ctx, voice);
    } catch (e) { return fail(ctx, e.message); }
  });

  // ---------- AI chat memory (per user, Supabase) ----------
  const memoryAll = ctx => ({ ...(setting(ctx, 'aiMemory', {}) || {}) });
  def('AI', 'memorychat', 'Chat with AI that remembers your conversation', 'memorychat <message>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'memorychat my name is Amina');
    const all = memoryAll(ctx);
    const key = `${ctx.session?.id || 'local'}:${userPart(ctx.sender)}`;
    const history = Array.isArray(all[key]) ? all[key] : [];
    const context = history.slice(-10).map(m => `${m.role === 'user' ? 'User' : 'AI'}: ${m.text}`).join('\n');
    const answer = await askGroq(ctx,
      'You are XBOT AI with memory of this user. Use the conversation history to remember facts about them. Reply in their language, concise.',
      `${context ? `History:\n${context}\n\n` : ''}User: ${txt(ctx)}`);
    if (!answer) return;
    history.push({ role: 'user', text: txt(ctx).slice(0, 500) }, { role: 'ai', text: answer.slice(0, 800) });
    all[key] = history.slice(-30);
    await saveSetting(ctx, 'ai_memory', all).catch(() => {});
    return reply(ctx, `🧠 ${answer.slice(0, 3000)}`);
  });
  def('AI', 'aimemory', 'Show or clear what AI remembers about you', 'aimemory show|forget', async ctx => {
    const all = memoryAll(ctx);
    const key = `${ctx.session?.id || 'local'}:${userPart(ctx.sender)}`;
    const action = (ctx.args[0] || 'show').toLowerCase();
    if (action === 'forget' || action === 'clear') {
      delete all[key];
      await saveSetting(ctx, 'ai_memory', all);
      return reply(ctx, '🧠 Memory cleared. AI has forgotten your conversation.');
    }
    const history = Array.isArray(all[key]) ? all[key] : [];
    if (!history.length) return reply(ctx, `🧠 No memory yet. Chat with ${prefixOf(ctx)}memorychat <message>`);
    const rows = history.slice(-10).map(m => `𖣘 ➤ ${m.role === 'user' ? 'You' : 'AI'}: ${m.text.slice(0, 120)}`);
    return reply(ctx, treeBox('🧠 AI MEMORY', [...rows, '', `𖣘 ➤ Forget: ${prefixOf(ctx)}aimemory forget`]));
  });

  // ---------- status saver ----------
  def('Media', 'savestatus', 'Save a WhatsApp status (quote it or give the number)', 'savestatus [number] (or quote a status)', async ctx => {
    const q = quotedOf(ctx);
    const quotedMedia = q ? mediaOf(q.message) : null;
    if (quotedMedia && ['imageMessage', 'videoMessage', 'audioMessage'].includes(quotedMedia.type)) {
      const buf = await quotedBuffer(ctx, ['imageMessage', 'videoMessage', 'audioMessage'],
        'Quote a status photo/video, then send .savestatus');
      if (!buf) return;
      const caption = quotedMedia.data.caption ? `\n${quotedMedia.data.caption}` : '';
      if (quotedMedia.type === 'videoMessage') return send(ctx, { video: buf, caption: `💾 Status saved${caption}` });
      if (quotedMedia.type === 'audioMessage') return send(ctx, { audio: buf, mimetype: 'audio/ogg; codecs=opus', ptt: true });
      return send(ctx, { image: buf, caption: `💾 Status saved${caption}` });
    }
    const number = String(ctx.args[0] || '').replace(/\D/g, '');
    if (!number) return usage(ctx, 'savestatus 255712345678  (latest status from that number), or quote a status');
    const list = statusCache.get(number) || [];
    const latest = list[list.length - 1];
    if (!latest) return fail(ctx, `No recent status seen from ${number}. The bot must see the status first (it caches statuses it receives).`);
    try {
      const media = findMedia(latest.msg.message);
      let buf = latest.buffer
        || (latest.downloadPromise ? await latest.downloadPromise.catch(() => null) : null);
      if (!buf?.length && typeof ctx.sock.downloadMediaMessage === 'function') {
        buf = await ctx.sock.downloadMediaMessage(latest.msg, media).catch(() => null);
      }
      if (!buf?.length) {
        const baileys = await import('@whiskeysockets/baileys');
        buf = await baileys.downloadMediaMessage(latest.msg, 'buffer', {},
          { logger: console, reuploadRequest: ctx.sock.updateMediaMessage });
      }
      if (!buf?.length) throw new Error('empty');
      const caption = media.data.caption ? `\n${media.data.caption}` : '';
      if (media.type === 'videoMessage') return send(ctx, { video: Buffer.from(buf), caption: `💾 Status from +${number}${caption}` });
      if (media.type === 'audioMessage') return send(ctx, { audio: Buffer.from(buf), mimetype: 'audio/ogg; codecs=opus', ptt: true });
      return send(ctx, { image: Buffer.from(buf), caption: `💾 Status from +${number}${caption}` });
    } catch { return fail(ctx, 'Could not download that status (it may have expired).'); }
  }, ['statusdl', 'getstatus']);

  // ---------- OCR (Groq vision) ----------
  def('Media', 'ocr', 'Read text from a quoted image', 'ocr (quote an image)', async ctx => {
    const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image with text, then send .ocr');
    if (!buf) return;
    try {
      let text;
      if (typeof ctx.ocrImage === 'function') text = await ctx.ocrImage(buf);
      else {
        const key = groqKey(ctx);
        if (!key) return fail(ctx, 'OCR is not set up yet. The owner must add GROQ_API_KEY.');
        const model = setting(ctx, 'groqVisionModel') || process.env.GROQ_VISION_MODEL
          || 'meta-llama/llama-4-scout-17b-16e-instruct';
        const data = await fetchJson('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model, temperature: 0,
            messages: [{ role: 'user', content: [
              { type: 'text', text: 'Extract ALL text from this image exactly as written. Return only the text, keep line breaks. If there is no text, reply: NO TEXT' },
              { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${buf.toString('base64')}` } },
            ] }],
          }),
        });
        text = data.choices?.[0]?.message?.content?.trim();
      }
      if (!text || text === 'NO TEXT') return fail(ctx, 'No readable text found in that image.');
      return reply(ctx, `🔤 ${text.slice(0, 3500)}`);
    } catch { return fail(ctx, 'OCR failed. Try a clearer image.'); }
  }, ['readtext']);

  // ---------- background remover ----------
  def('Media', 'removebg', 'Remove the background from a quoted image', 'removebg (quote an image)', async ctx => {
    const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send .removebg');
    if (!buf) return;
    try {
      const { png, removedRatio } = await removeBackground(buf);
      if (removedRatio < 0.02) return fail(ctx, 'Could not find a plain background to remove. Works best with a solid background.');
      return send(ctx, { document: png, mimetype: 'image/png', fileName: 'xbot-nobg.png',
        caption: `✂️ Background removed (${Math.round(removedRatio * 100)}%) · ${botName(ctx)}` });
    } catch { return fail(ctx, 'Background removal failed on that image.'); }
  }, ['bgremove', 'nobg']);

  // ---------- sticker pack (6 variants of a quoted image) ----------
  def('Sticker', 'stickerpack', 'Make a pack of 6 stickers from a quoted image', 'stickerpack (quote an image)', async ctx => {
    const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send .stickerpack');
    if (!buf) return;
    try {
      const sharp = (await import('sharp')).default;
      const base = sharp(buf).resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } });
      const circle = Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="250" fill="#fff"/></svg>');
      const variants = [
        () => base.clone().webp().toBuffer(),
        async () => sharp(await base.clone().png().toBuffer())
          .composite([{ input: circle, blend: 'dest-in' }]).webp().toBuffer(),
        () => base.clone().grayscale().webp().toBuffer(),
        () => base.clone().modulate({ saturation: 2.2 }).webp().toBuffer(),
        () => base.clone().negate({ alpha: false }).webp().toBuffer(),
        () => base.clone().rotate(8, { background: { r: 0, g: 0, b: 0, alpha: 0 } }).webp().toBuffer(),
      ];
      await reply(ctx, '🏷️ Making your sticker pack (6 stickers)…');
      for (const make of variants) await send(ctx, { sticker: await make() });
    } catch { return fail(ctx, 'Could not make a sticker pack from that image.'); }
  });

  // ---------- PDF maker ----------
  def('Tools', 'makepdf', 'Make a PDF from text or a quoted image', 'makepdf <text> (or quote an image)', async ctx => {
    const q = quotedOf(ctx);
    const media = q ? mediaOf(q.message) : null;
    if (media?.type === 'imageMessage') {
      const buf = await quotedBuffer(ctx, ['imageMessage'], 'Quote an image, then send .makepdf');
      if (!buf) return;
      try {
        const sharp = (await import('sharp')).default;
        const jpeg = await sharp(buf).jpeg({ quality: 90 }).toBuffer();
        const pdf = await makeImagePdf(jpeg);
        return send(ctx, { document: pdf, mimetype: 'application/pdf', fileName: 'xbot-image.pdf',
          caption: `📄 PDF ready · ${botName(ctx)}` });
      } catch { return fail(ctx, 'Could not make a PDF from that image.'); }
    }
    if (!txt(ctx)) return usage(ctx, 'makepdf <text to put in the PDF>');
    const pdf = makeTextPdf(botName(ctx), txt(ctx));
    return send(ctx, { document: pdf, mimetype: 'application/pdf', fileName: 'xbot.pdf',
      caption: `📄 PDF ready · ${botName(ctx)}` });
  }, ['topdf', 'pdfmaker']);

  // ---------- QR menu card ----------
  def('Tools', 'qrmenu', 'QR card to open this bot menu/shop/pair/pay', 'qrmenu', async ctx => {
    try {
      const QRCode = (await import('qrcode')).default;
      const sharp = (await import('sharp')).default;
      const number = userPart(ctx.session?.number || ctx.sock?.user?.id);
      const p = prefixOf(ctx);
      const items = [['Menu', 'menu'], ['Shop', 'shop'], ['Pair bot', 'pair'], ['Pay bundle', 'pay']];
      const tiles = [];
      for (let i = 0; i < items.length; i++) {
        const [label, cmd] = items[i];
        const link = number
          ? `https://wa.me/${number}?text=${enc(p + cmd)}`
          : `https://${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`;
        const qr = await QRCode.toBuffer(link, { width: 380, margin: 1 });
        const x = 70 + (i % 2) * 470; const y = 240 + Math.floor(i / 2) * 560;
        tiles.push(`<image x="${x}" y="${y}" width="380" height="380" href="data:image/png;base64,${qr.toString('base64')}"/>`
          + `<text x="${x + 190}" y="${y + 440}" font-family="sans-serif" font-size="44" font-weight="bold" fill="#ffffff" text-anchor="middle">${label}</text>`
          + `<text x="${x + 190}" y="${y + 495}" font-family="sans-serif" font-size="34" fill="#9CE800" text-anchor="middle">${p}${cmd}</text>`);
      }
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1420">
<rect width="1080" height="1420" fill="#0b1020"/>
<rect x="30" y="30" width="1020" height="1360" rx="48" fill="none" stroke="#9CE800" stroke-width="6"/>
<text x="540" y="130" font-family="sans-serif" font-size="76" font-weight="bold" fill="#9CE800" text-anchor="middle">${botName(ctx)}</text>
<text x="540" y="195" font-family="sans-serif" font-size="38" fill="#ffffff" text-anchor="middle">Scan a QR code to start</text>
${tiles.join('')}
<text x="540" y="1370" font-family="sans-serif" font-size="34" fill="#9CE800" text-anchor="middle">${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}</text></svg>`;
      const png = await sharp(Buffer.from(svg)).png().toBuffer();
      return send(ctx, { image: png, caption: `📱 ${botName(ctx)} QR menu — scan to open` });
    } catch { return fail(ctx, 'Could not make the QR menu card.'); }
  });

  // ---------- file converter ----------
  def('Tools', 'convertfile', 'Convert a quoted file to another format', 'convertfile <png|jpg|webp|pdf|mp3|ogg|mp4|gif> (quote a file)', async ctx => {
    const format = (ctx.args[0] || '').toLowerCase().replace('.', '');
    const supported = ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'mp3', 'ogg', 'mp4', 'gif'];
    if (!supported.includes(format)) return usage(ctx, `convertfile <${supported.join('|')}> (quote a file)`);
    const buf = await quotedBuffer(ctx, null, 'Quote a photo, video, audio or document, then send .convertfile <format>');
    if (!buf) return;
    try {
      if (['png', 'jpg', 'jpeg', 'webp'].includes(format)) {
        const sharp = (await import('sharp')).default;
        const out = format === 'png' ? await sharp(buf).png().toBuffer()
          : format === 'webp' ? await sharp(buf).webp().toBuffer()
            : await sharp(buf).jpeg({ quality: 92 }).toBuffer();
        return send(ctx, { document: out, mimetype: `image/${format === 'jpg' ? 'jpeg' : format}`,
          fileName: `xbot-file.${format}`, caption: `🔄 Converted to ${format.toUpperCase()}` });
      }
      if (format === 'pdf') {
        const sharp = (await import('sharp')).default;
        const jpeg = await sharp(buf).jpeg({ quality: 90 }).toBuffer().catch(() => null);
        const pdf = jpeg ? await makeImagePdf(jpeg) : makeTextPdf(botName(ctx), buf.toString('utf8').slice(0, 8000));
        return send(ctx, { document: pdf, mimetype: 'application/pdf', fileName: 'xbot-file.pdf', caption: '🔄 Converted to PDF' });
      }
      const args = {
        mp3: (i, o) => ['-i', i, '-vn', '-codec:a', 'libmp3lame', '-b:a', '128k', o],
        ogg: (i, o) => ['-i', i, '-vn', '-codec:a', 'libopus', '-b:a', '64k', o],
        mp4: (i, o) => ['-i', i, '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-codec:v', 'libx264', '-pix_fmt', 'yuv420p', '-codec:a', 'aac', o],
        gif: (i, o) => ['-i', i, '-t', '15', '-filter_complex', '[0:v]fps=12,scale=480:-1:flags=lanczos,split[a][b];[a]palettegen[p];[b][p]paletteuse', o],
      }[format];
      const out = await convertMedia(buf, format, args);
      const mimes = { mp3: 'audio/mpeg', ogg: 'audio/ogg', mp4: 'video/mp4', gif: 'image/gif' };
      return send(ctx, { document: out, mimetype: mimes[format], fileName: `xbot-file.${format}`,
        caption: `🔄 Converted to ${format.toUpperCase()}` });
    } catch (e) { return fail(ctx, `Conversion to ${format} failed: ${e.message}`); }
  }, ['fileconvert']);

  // ---------- group link checker (batch safety/validity, not inviteinfo) ----------
  def('Group', 'checklink', 'Check if group/channel/any links are valid and safe', 'checklink <link> [more links]', async ctx => {
    const urls = String(ctx.argText || '').match(/https?:\/\/[^\s]+/gi) || [];
    if (!urls.length) return usage(ctx, 'checklink https://chat.whatsapp.com/XXXX');
    const rows = [];
    for (const raw of urls.slice(0, 5)) {
      const url = safeHttpUrl(raw);
      if (!url) { rows.push(`𖣘 ➤ ❌ Unsafe/invalid link\n     ${raw.slice(0, 80)}`); continue; }
      const host = hostOf(url);
      const invite = url.match(/chat\.whatsapp\.com\/([A-Za-z0-9]{10,})/);
      const channel = url.match(/whatsapp\.com\/channel\/([A-Za-z0-9]+)/);
      try {
        if (invite && typeof ctx.sock.groupGetInviteInfo === 'function') {
          const info = await ctx.sock.groupGetInviteInfo(invite[1]);
          rows.push(`𖣘 ➤ ✅ Group link works: *${info.subject || 'Group'}*\n     Members: ${info.size ?? info.participants?.length ?? '?'}`);
        } else if (channel) {
          rows.push('𖣘 ➤ ✅ WhatsApp channel link format is valid');
        } else {
          const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(15000),
            headers: { 'User-Agent': 'Mozilla/5.0' } });
          const finalHost = hostOf(res.url);
          rows.push(`𖣘 ➤ ${res.ok ? '✅' : '⚠️'} ${host} — HTTP ${res.status}${finalHost !== host ? `\n     Redirects to: ${finalHost}` : ''}`);
        }
      } catch {
        rows.push(`𖣘 ➤ ❌ Link does not work / expired\n     ${url.slice(0, 80)}`);
      }
    }
    return reply(ctx, treeBox('🔗 LINK CHECK', rows));
  }, ['linkcheck']);

  // ---------- poll templates ----------
  def('Group', 'pollmaker', 'Create a ready-made poll from a template', 'pollmaker <yesno|rating|days|time|food> <question>', async ctx => {
    const templates = {
      yesno: ['Yes ✅', 'No ❌', 'Maybe 🤔'],
      rating: ['⭐ 1', '⭐⭐ 2', '⭐⭐⭐ 3', '⭐⭐⭐⭐ 4', '⭐⭐⭐⭐⭐ 5'],
      days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
      time: ['Morning 🌅', 'Afternoon ☀️', 'Evening 🌆', 'Night 🌙'],
      food: ['Pilau 🍚', 'Chips 🍟', 'Nyama Choma 🍖', 'Ugali 🍛', 'Pizza 🍕'],
    };
    const kind = (ctx.args[0] || '').toLowerCase();
    const question = ctx.args.slice(1).join(' ').trim();
    if (!templates[kind] || !question) {
      return usage(ctx, 'pollmaker yesno Should we meet tomorrow?  (templates: yesno, rating, days, time, food)');
    }
    return send(ctx, { poll: { name: question.slice(0, 200), values: templates[kind], selectableCount: 1 } });
  });

  // ---------- group stats ----------
  def('Group', 'groupstats', 'Group statistics: members, admins, countries', 'groupstats', async ctx => {
    const meta = await groupMeta(ctx);
    if (!meta) return;
    const participants = meta.participants || [];
    const admins = participants.filter(p => p.admin).length;
    const countries = {};
    for (const p of participants) {
      const num = userPart(p.phoneNumber || p.id || p.jid);
      const code = ['255', '254', '256', '250', '257', '234', '27', '91', '44', '1']
        .find(c => num.startsWith(c)) || num.slice(0, 3) || '?';
      countries[code] = (countries[code] || 0) + 1;
    }
    const top = Object.entries(countries).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([code, n]) => `𖣘 ➤ +${code} — ${n} member(s)`);
    const ageDays = meta.creation ? Math.floor((Date.now() / 1000 - meta.creation) / 86400) : null;
    return reply(ctx, treeBox('📊 GROUP STATS', [
      `𖣘 ➤ *${meta.subject || 'Group'}*`,
      `𖣘 ➤ Members — ${participants.length}`,
      `𖣘 ➤ Admins — ${admins}`,
      `𖣘 ➤ Regular members — ${participants.length - admins}`,
      ...(ageDays !== null ? [`𖣘 ➤ Group age — ${ageDays} day(s)`] : []),
      '',
      '𖣘 ➤ *Countries (by number)*',
      ...top,
    ]));
  });

  // ---------- bug-protection menu (protection only, no payload sending) ----------
  def('Group', 'bugmenu', 'Anti-bug protection commands and settings', 'bugmenu', ctx => {
    const p = prefixOf(ctx);
    const inGroupNow = isGroup(ctx);
    const status = name => (inGroupNow
      ? (groupToggle(ctx.settings, name, ctx.jid, ctx.session?.id) ? 'ON' : 'OFF') : 'group only');
    const rows = [
      `𖣘 ➤ *Anti-bug:* ${status('antibug')} (ON by default)`,
      `𖣘 ➤ ${p}antibug on|off — delete bug/crash payloads, kick sender`,
      `𖣘 ➤ ${p}antispam on|off — repeated messages (${status('antispam')})`,
      `𖣘 ➤ ${p}antiflood on|off — message flooding (${status('antiflood')})`,
      `𖣘 ➤ ${p}antilongtext on|off — very long crash texts (${status('antilongtext')})`,
      `𖣘 ➤ ${p}antitag on|off — mass-tag payloads (${status('antitag')})`,
      `𖣘 ➤ ${p}antidocument on|off — dangerous files (${status('antidocument')})`,
      `𖣘 ➤ ${p}warn @user — warn a member`,
      `𖣘 ➤ ${p}warnlimit <n> — warnings before auto-kick`,
      `𖣘 ➤ ${p}modaction warn|delete|kick — violation action (bot owner)`,
      `𖣘 ➤ ${p}modstats — moderation statistics`,
      `𖣘 ➤ ${p}antifeatures — all anti features status`,
      '',
      '🛡️ Protection only: invisible-character floods, crash texts,',
      'mass mentions and bug files are deleted; sender is kicked',
      'when the bot is a group admin.',
    ];
    return reply(ctx, treeBox('🛡️ ANTI-BUG PROTECTION', rows));
  });

  // ---------- bundle shop inside WhatsApp ----------
  def('General', 'shop', 'Buy bot bundles inside WhatsApp (day/week/month)', 'shop', ctx => {
    const p = prefixOf(ctx);
    const bundles = (setting(ctx, 'bundles', []) || []).filter(b => b.active !== false);
    const rows = bundles.flatMap(b => [
      `𖣘 ➤ *${b.label}* — ${b.days} day(s)`,
      `     TZS ${Number(b.price_tzs ?? b.price ?? 0).toLocaleString('en-US')} · ${b.extra_numbers ?? 1} number(s)${b.featured ? ' · ⭐ Popular' : ''}`,
      ...(b.description ? [`     ${b.description}`] : []),
      `     Buy: ${p}pay ${b.id}`,
    ]);
    return reply(ctx, treeBox('🛒 XBOT SHOP', [
      ...rows,
      '',
      `𖣘 ➤ ${p}pay <days> — any days, e.g. ${p}pay 14`,
      '𖣘 ➤ Pay: USSD prompt to your Tanzania number',
      `𖣘 ➤ Website: ${setting(ctx, 'siteDomain', 'xbot.lupinverse.site')}`,
    ]));
  }, ['bundleshop', 'botshop']);

  // ---------- birthdays ----------
  const birthdaysAll = ctx => [...(setting(ctx, 'birthdays', []) || [])];
  def('General', 'addbirthday', 'Save a birthday reminder', 'addbirthday <name> <DD/MM>', async ctx => {
    const parsed = parseBirthday(txt(ctx));
    if (!parsed) return usage(ctx, 'addbirthday Amina 14/02');
    const all = birthdaysAll(ctx);
    const mine = all.filter(b => b.jid === ctx.jid && (!ctx.session?.id || b.session_id === ctx.session.id));
    if (mine.length >= 50) return fail(ctx, 'Too many birthdays in this chat (max 50).');
    if (mine.some(b => b.name.toLowerCase() === parsed.name.toLowerCase())) {
      return fail(ctx, `${parsed.name} is already saved. Remove first: ${prefixOf(ctx)}delbirthday ${parsed.name}`);
    }
    all.push({ id: `bday_${crypto.randomBytes(5).toString('hex')}`, ...parsed,
      jid: ctx.jid, session_id: ctx.session?.id || null, created_by: ctx.sender, last_sent_year: null });
    await saveSetting(ctx, 'birthdays', all);
    return reply(ctx, `🎂 Saved: *${parsed.name}* — ${String(parsed.day).padStart(2, '0')}/${String(parsed.month).padStart(2, '0')}. I will remind this chat on the day.`);
  });
  def('General', 'birthdays', 'List saved birthdays in this chat', 'birthdays', ctx => {
    const mine = birthdaysAll(ctx).filter(b => b.jid === ctx.jid && (!ctx.session?.id || b.session_id === ctx.session.id))
      .sort((a, b) => a.month - b.month || a.day - b.day);
    if (!mine.length) return reply(ctx, `No birthdays saved. Add one: ${prefixOf(ctx)}addbirthday Amina 14/02`);
    const now = new Date();
    const rows = mine.map(b => {
      let next = new Date(now.getFullYear(), b.month - 1, b.day);
      if (next < new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
        next = new Date(now.getFullYear() + 1, b.month - 1, b.day);
      }
      const days = Math.round((next - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
      return `𖣘 ➤ 🎂 *${b.name}* — ${String(b.day).padStart(2, '0')}/${String(b.month).padStart(2, '0')} (${days === 0 ? 'TODAY 🎉' : `in ${days} day(s)`})`;
    });
    return reply(ctx, treeBox('🎂 BIRTHDAYS', rows));
  });
  def('General', 'delbirthday', 'Remove a saved birthday', 'delbirthday <name>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'delbirthday Amina');
    const all = birthdaysAll(ctx);
    const next = all.filter(b => !(b.jid === ctx.jid && (!ctx.session?.id || b.session_id === ctx.session.id) && b.name.toLowerCase() === txt(ctx).toLowerCase()));
    if (next.length === all.length) return fail(ctx, `No birthday saved for ${txt(ctx)} in this chat.`);
    await saveSetting(ctx, 'birthdays', next);
    return reply(ctx, `✅ Birthday removed: ${txt(ctx)}`);
  });

  // ---------- football live scores (ESPN, free) ----------
  def('Sports', 'livescore', 'Live football scores and today matches', 'livescore [team]', async ctx => {
    try {
      const data = typeof ctx.liveScoreFetch === 'function'
        ? await ctx.liveScoreFetch()
        : await fetchJson('https://site.api.espn.com/apis/site/v2/sports/soccer/all/scoreboard');
      let events = data.events || [];
      const wanted = txt(ctx).toLowerCase();
      if (wanted) events = events.filter(e => (e.name || '').toLowerCase().includes(wanted));
      if (!events.length) return reply(ctx, wanted ? `No match found today for "${txt(ctx)}".` : 'No football matches on the board today.');
      const rows = events.slice(0, 12).map(e => {
        const comp = e.competitions?.[0] || {};
        const [home, away] = comp.competitors || [];
        const state = comp.status?.type?.state;
        const clock = comp.status?.displayClock;
        const when = e.date ? new Date(e.date).toLocaleTimeString('en-GB',
          { timeZone: setting(ctx, 'timezone'), hour: '2-digit', minute: '2-digit' }) : '';
        const score = home && away ? `${home.team?.shortDisplayName || home.team?.displayName} ${home.score ?? 0} - ${away.score ?? 0} ${away.team?.shortDisplayName || away.team?.displayName}` : e.name;
        const tag = state === 'in' ? `🔴 LIVE ${clock || ''}` : state === 'post' ? '✅ FT' : `🕐 ${when}`;
        return `𖣘 ➤ ${tag}\n     ${score}`;
      });
      return reply(ctx, treeBox('⚽ LIVE SCORES', rows));
    } catch { return fail(ctx, 'Live scores are unavailable right now. Try again later.'); }
  }, ['footballscore', 'scores']);

  // ---------- movie search (Wikipedia) ----------
  def('Search & Info', 'moviesearch', 'Search movies and get posters/info list', 'moviesearch <title>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'moviesearch Avatar');
    try {
      const data = await fetchJson('https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search'
        + `&gsrsearch=${enc(`${txt(ctx)} film`)}&gsrlimit=6&prop=pageimages|extracts&exintro=1&explaintext=1&exchars=160&pithumbsize=400`);
      const pages = Object.values(data.query?.pages || {})
        .sort((a, b) => (a.index || 0) - (b.index || 0));
      if (!pages.length) return fail(ctx, `No movie found for "${txt(ctx)}".`);
      const rows = pages.map(pg => `𖣘 ➤ 🎬 *${pg.title}*\n     ${(pg.extract || '').replace(/\s+/g, ' ').slice(0, 140)}`);
      const poster = pages.find(pg => pg.thumbnail?.source)?.thumbnail?.source;
      const text = treeBox('🎬 MOVIE SEARCH', rows);
      if (poster) return send(ctx, { image: { url: poster }, caption: text.slice(0, 1000) });
      return reply(ctx, text);
    } catch { return fail(ctx, 'Movie search failed. Try again later.'); }
  });

  // ---------- channel post scheduler (owner) ----------
  const channelJobs = ctx => [...(setting(ctx, 'channel_posts', []) || [])];
  def('Automation', 'channelschedule', 'Schedule a post to your WhatsApp channel (owner)', 'channelschedule 10m|18:30 <text>', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const parsed = parseWhen(txt(ctx));
    if (!parsed || !parsed.rest) return usage(ctx, 'channelschedule 18:30 Habari wadau, mkeka mpya umetoka!');
    const channelJid = setting(ctx, 'mainChannel', {})?.jid || setting(ctx, 'main_channel', {})?.jid;
    if (!channelJid) return fail(ctx, 'Channel is not resolved yet. Connect the bot first so it follows the channel and learns its JID.');
    const jobs = channelJobs(ctx);
    const job = { id: `chan_${crypto.randomBytes(5).toString('hex')}`, session_id: ctx.session?.id || null,
      channel_jid: channelJid, text: parsed.rest.slice(0, 1500), at: parsed.at,
      created_by: ctx.sender, created_at: new Date().toISOString() };
    jobs.push(job);
    await saveSetting(ctx, 'channel_posts', jobs);
    const when = new Date(parsed.at).toLocaleString('en-GB', { timeZone: setting(ctx, 'timezone') });
    return reply(ctx, `📢 Channel post scheduled for ${when}.\nID: ${job.id}`);
  });
  def('Automation', 'channelposts', 'List scheduled channel posts (owner)', 'channelposts', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const jobs = channelJobs(ctx).filter(j => !ctx.session?.id || j.session_id === ctx.session.id).sort((a, b) => a.at - b.at);
    if (!jobs.length) return reply(ctx, `No scheduled channel posts. Add one: ${prefixOf(ctx)}channelschedule 18:30 <text>`);
    const rows = jobs.map(j => `𖣘 ➤ ${new Date(j.at).toLocaleString('en-GB', { timeZone: setting(ctx, 'timezone') })}\n     ${j.text.slice(0, 80)}\n     ${j.id}`);
    return reply(ctx, treeBox('📢 CHANNEL POSTS', rows));
  });
  def('Automation', 'cancelchannelpost', 'Cancel a scheduled channel post (owner)', 'cancelchannelpost <id>', async ctx => {
    if (!(await requireOwner(ctx))) return;
    const id = (ctx.args[0] || '').trim();
    if (!id) return usage(ctx, 'cancelchannelpost <id>');
    const jobs = channelJobs(ctx);
    const next = jobs.filter(j => !(j.id === id && (!ctx.session?.id || j.session_id === ctx.session.id)));
    if (next.length === jobs.length) return fail(ctx, 'No scheduled channel post with that ID.');
    await saveSetting(ctx, 'channel_posts', next);
    return reply(ctx, '✅ Channel post cancelled.');
  });
}
