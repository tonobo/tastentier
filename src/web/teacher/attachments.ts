// Images the learner sends with a chat message (screenshots, photos): which files are taken, how they are
// scaled down before the upload, and the upload itself. The decisions are pure functions (unit-tested); the
// canvas work runs in the browser only.

import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE, type ChatAttachment } from '../../shared/teacherChat';

export const MAX_ATTACHMENTS = MAX_ATTACHMENTS_PER_MESSAGE;
/** longest edge after scaling */
export const MAX_EDGE = 2000;
/** a file stays as it is (a PNG screenshot: sharp text) up to the size the server takes, larger ones are re-encoded */
export const PNG_KEEP_BYTES = MAX_ATTACHMENT_BYTES;
/** quality of re-encoded JPEG/WebP */
export const QUALITY = 0.85;

export type ImageMime = ChatAttachment['mime'];
export const IMAGE_MIMES: readonly ImageMime[] = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
export const isImageMime = (m: string): m is ImageMime => (IMAGE_MIMES as readonly string[]).includes(m);

export type Rejection = { name: string; reason: 'type' | 'limit' };

/** Split dropped/pasted/picked files into those taken (images, up to the limit) and those refused. */
export function acceptFiles<F extends { name: string; type: string }>(already: number, files: F[]): { accepted: F[]; rejected: Rejection[] } {
  const accepted: F[] = [];
  const rejected: Rejection[] = [];
  for (const f of files) {
    if (!isImageMime(f.type)) rejected.push({ name: f.name, reason: 'type' });
    else if (already + accepted.length >= MAX_ATTACHMENTS) rejected.push({ name: f.name, reason: 'limit' });
    else accepted.push(f);
  }
  return { accepted, rejected };
}

/** Size after scaling the longest edge down to `max` (never up). */
export function fitSize(width: number, height: number, max = MAX_EDGE): { width: number; height: number; scaled: boolean } {
  const long = Math.max(width, height);
  if (long <= max || long <= 0) return { width, height, scaled: false };
  const f = max / long;
  return { width: Math.max(1, Math.round(width * f)), height: Math.max(1, Math.round(height * f)), scaled: true };
}

export type EncodePlan = { keep: true } | { keep: false; mime: ImageMime; quality?: number };

/**
 * How to encode an image for the upload. Small enough and of the right size: send the file as it is.
 * PNG (screenshots) stays PNG up to the upload limit, bigger ones become WebP (or JPEG where the browser cannot write WebP);
 * photos become JPEG/WebP at 0.85; a GIF is kept unless it must be scaled (then the first frame as PNG).
 */
export function encodePlan(img: { mime: ImageMime; bytes: number; width: number; height: number }, canWebp = true): EncodePlan {
  const { scaled } = fitSize(img.width, img.height);
  const lossy = (): EncodePlan => ({ keep: false, mime: canWebp ? 'image/webp' : 'image/jpeg', quality: QUALITY });
  switch (img.mime) {
    case 'image/png':
      if (img.bytes <= PNG_KEEP_BYTES) return scaled ? { keep: false, mime: 'image/png' } : { keep: true };
      return lossy();
    case 'image/gif':
      return scaled || img.bytes > PNG_KEEP_BYTES ? { keep: false, mime: 'image/png' } : { keep: true };
    case 'image/jpeg':
      return scaled || img.bytes > PNG_KEEP_BYTES ? { keep: false, mime: 'image/jpeg', quality: QUALITY } : { keep: true };
    case 'image/webp':
      return scaled || img.bytes > PNG_KEEP_BYTES ? { keep: false, mime: 'image/webp', quality: QUALITY } : { keep: true };
  }
}

/** File name that fits the encoding ("Bildschirmfoto.png" re-encoded as WebP → "Bildschirmfoto.webp"). */
export function renameFor(name: string, mime: ImageMime): string {
  const ext = mime === 'image/jpeg' ? 'jpg' : mime.slice(6);
  const base = (name || 'image').replace(/\.[a-z0-9]{1,5}$/i, '');
  return `${base}.${ext}`;
}

export interface PreparedImage {
  blob: Blob;
  mime: ImageMime;
  name: string;
  width: number;
  height: number;
}

let webpSupport: boolean | null = null;
function canEncodeWebp(): boolean {
  if (webpSupport === null) {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      webpSupport = c.toDataURL('image/webp').startsWith('data:image/webp');
    } catch {
      webpSupport = false;
    }
  }
  return webpSupport;
}

/** Browser only: scale and re-encode as `encodePlan` says. */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const mime = file.type as ImageMime;
  const bitmap = await createImageBitmap(file);
  try {
    const plan = encodePlan({ mime, bytes: file.size, width: bitmap.width, height: bitmap.height }, canEncodeWebp());
    if (plan.keep) return { blob: file, mime, name: file.name || renameFor('', mime), width: bitmap.width, height: bitmap.height };
    const size = fitSize(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d')!;
    if (plan.mime === 'image/jpeg') {
      // JPEG has no transparency: white, like paper
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const encode = (type: ImageMime, quality?: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));
    let blob = await encode(plan.mime, plan.quality);
    // a scaled PNG of a photo can still be too large for the upload: then it is sent lossy
    if (blob && blob.size > MAX_ATTACHMENT_BYTES && plan.mime === 'image/png') blob = await encode(canEncodeWebp() ? 'image/webp' : 'image/jpeg', QUALITY);
    if (!blob) throw new Error('encode');
    const out = blob.type && isImageMime(blob.type) ? blob.type : plan.mime;
    return { blob, mime: out, name: renameFor(file.name, out), width: size.width, height: size.height };
  } finally {
    bitmap.close();
  }
}
