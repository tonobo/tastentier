// Images waiting in the composer: each one is scaled, uploaded at once (with progress) and sent by id with the
// message. Removing one cancels its upload.

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type ChatAttachment } from '../api';
import { acceptFiles, prepareImage, type Rejection } from './attachments';

export interface DraftImage {
  key: string;
  name: string;
  /** object URL of the original, for the thumbnail */
  preview: string;
  status: 'preparing' | 'uploading' | 'done' | 'error';
  progress: number;
  attachment?: ChatAttachment;
  error?: string;
}

let counter = 0;

export function useAttachmentDrafts() {
  const [items, setItems] = useState<DraftImage[]>([]);
  const [rejected, setRejected] = useState<Rejection[]>([]);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const aborts = useRef(new Map<string, AbortController>());

  const patch = (key: string, p: Partial<DraftImage>) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...p } : x)));

  const upload = useCallback(async (key: string, file: File) => {
    const ctl = new AbortController();
    aborts.current.set(key, ctl);
    try {
      const img = await prepareImage(file);
      if (ctl.signal.aborted) return;
      patch(key, { status: 'uploading', progress: 0 });
      const attachment = await api.uploadAttachment(img.blob, img.mime, img.name, (p) => patch(key, { progress: p }), ctl.signal);
      patch(key, { status: 'done', progress: 1, attachment });
    } catch (e) {
      if (!ctl.signal.aborted) patch(key, { status: 'error', error: e instanceof Error ? e.message : String(e) });
    } finally {
      aborts.current.delete(key);
    }
  }, []);

  const add = useCallback(
    (files: File[]) => {
      const { accepted, rejected: no } = acceptFiles(itemsRef.current.length, files);
      setRejected(no);
      const fresh = accepted.map((f) => ({ file: f, item: { key: `img${++counter}`, name: f.name, preview: URL.createObjectURL(f), status: 'preparing' as const, progress: 0 } }));
      if (!fresh.length) return;
      setItems((xs) => [...xs, ...fresh.map((x) => x.item)]);
      for (const x of fresh) void upload(x.item.key, x.file);
    },
    [upload],
  );

  const remove = useCallback((key: string) => {
    aborts.current.get(key)?.abort();
    setItems((xs) => {
      const gone = xs.find((x) => x.key === key);
      if (gone) URL.revokeObjectURL(gone.preview);
      return xs.filter((x) => x.key !== key);
    });
    setRejected([]);
  }, []);

  /** after sending: the thumbnails go, the sent message shows the server's copies */
  const clear = useCallback(() => {
    for (const x of itemsRef.current) URL.revokeObjectURL(x.preview);
    setItems([]);
    setRejected([]);
  }, []);

  useEffect(
    () => () => {
      for (const c of aborts.current.values()) c.abort();
      for (const x of itemsRef.current) URL.revokeObjectURL(x.preview);
    },
    [],
  );

  const busy = items.some((x) => x.status === 'preparing' || x.status === 'uploading');
  const ready = items.filter((x) => x.status === 'done').map((x) => x.attachment!.id);
  return { items, rejected, add, remove, clear, busy, ready };
}

export type AttachmentDrafts = ReturnType<typeof useAttachmentDrafts>;

/** Image files of a paste or drop (screenshots come as clipboard files). */
export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  const files = Array.from(data.files ?? []);
  if (files.length) return files;
  return Array.from(data.items ?? [])
    .filter((i) => i.kind === 'file')
    .map((i) => i.getAsFile())
    .filter((f): f is File => !!f);
}
