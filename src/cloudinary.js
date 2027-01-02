// Cloudinary media store for Xmirror. Keys come ONLY from env
// (CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET —
// same account as luperverse; values are never in code/chat). Media bytes
// go to Cloudinary; Supabase keeps only the link, inside the encrypted
// Xmirror payload.
import crypto from 'node:crypto';

export function cloudinaryConfig(env = process.env) {
  return {
    cloudName: (env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (env.CLOUDINARY_API_SECRET || '').trim(),
    uploadPreset: (env.CLOUDINARY_UPLOAD_PRESET || '').trim(),
    maxBytes: Math.max(1, Number(env.XMIRROR_MEDIA_MAX_MB || 25) || 25) * 1024 * 1024,
  };
}
export const cloudinaryReady = (cfg = cloudinaryConfig()) =>
  Boolean(cfg.cloudName && ((cfg.apiKey && cfg.apiSecret) || cfg.uploadPreset));

export function cloudinarySignature(params, apiSecret) {
  const toSign = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`).join('&');
  return crypto.createHash('sha1').update(toSign + apiSecret).digest('hex');
}

const EXT = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/3gpp': '3gp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a', 'application/pdf': 'pdf',
};
export const resourceTypeFor = (type, mime = '') =>
  type === 'image' || type === 'sticker' || mime.startsWith('image/') ? 'image'
    : type === 'video' || type === 'audio' || type === 'voice'
      || mime.startsWith('video/') || mime.startsWith('audio/') ? 'video' : 'raw';

// Upload one buffer. Returns { url, publicId, resourceType, format, bytes,
// width, height, duration } or null when not configured / too big / failed
// (caller keeps the label-only message; nothing fake is shown).
export async function uploadToCloudinary(buffer, {
  type = 'document', mime = '', fileName = '', folder = 'xmirror',
  cfg = cloudinaryConfig(), fetchImpl = fetch,
} = {}) {
  if (!buffer?.length || buffer.length > cfg.maxBytes || !cloudinaryReady(cfg)) return null;
  const resourceType = resourceTypeFor(type, mime);
  const ext = EXT[String(mime).split(';')[0].trim()]
    || String(fileName).split('.').pop()?.replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'bin';
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime || 'application/octet-stream' }),
    `media.${ext}`);
  form.append('folder', folder);
  if (cfg.apiKey && cfg.apiSecret) {
    const timestamp = Math.floor(Date.now() / 1000);
    form.append('api_key', cfg.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('signature', cloudinarySignature({ folder, timestamp }, cfg.apiSecret));
  } else {
    form.append('upload_preset', cfg.uploadPreset);
  }
  try {
    const res = await fetchImpl(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${resourceType}/upload`,
      { method: 'POST', body: form });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.secure_url) return null;
    return {
      url: data.secure_url, publicId: data.public_id || null,
      resourceType: data.resource_type || resourceType,
      format: data.format || ext, bytes: data.bytes || buffer.length,
      width: data.width || null, height: data.height || null,
      duration: data.duration || null,
    };
  } catch { return null; }
}
