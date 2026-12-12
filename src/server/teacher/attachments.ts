// Images the learner attaches to a chat message (a photo of the sheet music, a screenshot of the app). The type is
// decided by the file's magic bytes, never by what the client claims; the bytes live in Postgres (bytea).

import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE, type ChatAttachment } from '../../shared/teacherChat.js';
import type { Sql } from '../db.js';
import { isUuid } from './threads.js';

export { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS_PER_MESSAGE };
/** Uploads of a learner that are not sent yet: more than a few messages' worth are leftovers of removed drafts. */
export const MAX_UNSENT_UPLOADS = 3 * MAX_ATTACHMENTS_PER_MESSAGE;

export type ImageMime = ChatAttachment['mime'];

/** The image type by its magic bytes; null when it is none of the accepted ones. */
export function sniffImage(b: Buffer): ImageMime | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 6 && (b.toString('latin1', 0, 6) === 'GIF87a' || b.toString('latin1', 0, 6) === 'GIF89a')) return 'image/gif';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/** Width and height from the header, when it can be read cheaply. */
export function imageSize(b: Buffer, mime: ImageMime): { width: number; height: number } | null {
  try {
    if (mime === 'image/png' && b.length >= 24) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (mime === 'image/gif' && b.length >= 10) return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    if (mime === 'image/webp' && b.length >= 30) {
      const chunk = b.toString('latin1', 12, 16);
      if (chunk === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (chunk === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      if (chunk === 'VP8L') {
        const bits = b.readUInt32LE(21);
        return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
      }
    }
    if (mime === 'image/jpeg') {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marker = b[i + 1];
        const len = b.readUInt16BE(i + 2);
        // SOF0..SOF15 without DHT (C4), JPG (C8) and DAC (CC)
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch {
    /* truncated header */
  }
  return null;
}

/** A file name that is safe to show and to put into a header. */
export function cleanName(name: string | undefined, mime: ImageMime): string {
  const base = (name ?? '').split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f"]/g, '').trim().slice(0, 120);
  return base || `image.${mime.slice(6).replace('jpeg', 'jpg')}`;
}

const COLS = 'id, mime, name, width, height, bytes';

export function attachmentFromRow(r: Record<string, unknown>): ChatAttachment {
  return {
    id: r.id as string, mime: r.mime as ImageMime, name: r.name as string, bytes: r.bytes as number,
    ...(r.width != null ? { width: r.width as number } : {}), ...(r.height != null ? { height: r.height as number } : {}),
  };
}

export async function storeAttachment(sql: Sql, userId: string, data: Buffer, mime: ImageMime, name: string): Promise<ChatAttachment> {
  const size = imageSize(data, mime);
  const [row] = await sql`
    INSERT INTO chat_attachments (user_id, mime, name, width, height, bytes, data)
    VALUES (${userId}, ${mime}, ${name}, ${size?.width ?? null}, ${size?.height ?? null}, ${data.length}, ${data})
    RETURNING ${sql.unsafe(COLS)}`;
  // There is no "remove draft" request: the oldest unsent uploads beyond the cap go when a new one arrives, so a
  // learner (or a script with their login) cannot fill the database with images that are never sent.
  await sql`
    DELETE FROM chat_attachments WHERE user_id = ${userId} AND message_id IS NULL
      AND id NOT IN (SELECT id FROM chat_attachments WHERE user_id = ${userId} AND message_id IS NULL ORDER BY created_at DESC, id LIMIT ${MAX_UNSENT_UPLOADS})`;
  return attachmentFromRow(row);
}

export async function loadAttachment(sql: Sql, userId: string, id: string): Promise<(ChatAttachment & { data: Buffer }) | null> {
  if (!isUuid(id)) return null;
  const [row] = await sql`SELECT ${sql.unsafe(COLS)}, data FROM chat_attachments WHERE id = ${id} AND user_id = ${userId}`;
  return row ? { ...attachmentFromRow(row), data: row.data as Buffer } : null;
}

/** The images of a message, with their bytes (for the model). */
export async function messageImages(sql: Sql, messageId: string | number): Promise<{ id: string; mime: ImageMime; name: string; data: Buffer }[]> {
  const rows = await sql`SELECT id, mime, name, data FROM chat_attachments WHERE message_id = ${messageId} ORDER BY created_at, id`;
  return rows.map((r) => ({ id: r.id as string, mime: r.mime as ImageMime, name: r.name as string, data: r.data as Buffer }));
}
