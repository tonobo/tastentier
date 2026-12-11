// Images in the chat: the tray of images waiting in the composer (thumbnail, progress, remove) and the images
// of a sent message (thumbnails that open a lightbox).

import { useEffect, useRef, useState } from 'react';
import { api, type ChatAttachment } from '../api';
import type { Translate } from '../../shared/i18n/core';
import type { teacherMsg } from '../pages/Teacher.i18n';
import { MAX_ATTACHMENTS } from './attachments';
import type { AttachmentDrafts } from './useAttachmentDrafts';

type T = Translate<typeof teacherMsg.de>;

export function AttachmentTray({ drafts, t }: { drafts: AttachmentDrafts; t: T }) {
  if (!drafts.items.length && !drafts.rejected.length) return null;
  const tooMany = drafts.rejected.some((r) => r.reason === 'limit');
  const wrong = drafts.rejected.filter((r) => r.reason === 'type');
  return (
    <div className="attach-tray" data-testid="attach-tray">
      {drafts.items.length > 0 && (
        <ul className="attach-list">
          {drafts.items.map((x) => (
            <li key={x.key} className={`attach-item ${x.status}`} data-testid="attach-item" data-status={x.status}>
              <img src={x.preview} alt={x.name} />
              {(x.status === 'preparing' || x.status === 'uploading') && (
                <span className="attach-progress" role="progressbar" aria-label={t('attachUploading', { name: x.name })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(x.progress * 100)}>
                  <i style={{ width: `${Math.round(x.progress * 100)}%` }} />
                </span>
              )}
              {x.status === 'error' && <span className="attach-error" role="alert">{t('attachFailed')}</span>}
              <button type="button" className="attach-remove" onClick={() => drafts.remove(x.key)} aria-label={t('attachRemove', { name: x.name })} data-testid="attach-remove">✕</button>
            </li>
          ))}
        </ul>
      )}
      {(tooMany || wrong.length > 0) && (
        <p className="muted small attach-note" role="status" data-testid="attach-note">
          {tooMany ? t('attachTooMany', { n: MAX_ATTACHMENTS }) : t('attachWrongType')}
        </p>
      )}
    </div>
  );
}

/** Images of a sent message; a click shows one large. */
export function MessageImages({ attachments, t }: { attachments: ChatAttachment[]; t: T }) {
  const [open, setOpen] = useState<ChatAttachment | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);
  // back to the thumbnail once the dialog is gone (while it is modal, the page behind cannot take the focus)
  useEffect(() => {
    if (open) wasOpen.current = true;
    else if (wasOpen.current) {
      wasOpen.current = false;
      opener.current?.focus();
    }
  }, [open]);
  return (
    <>
      <div className="msg-images" data-testid="msg-images">
        {attachments.map((a) => (
          <button
            key={a.id} type="button" className="msg-image" aria-label={t('imageOpen', { name: a.name })} data-testid="msg-image"
            onClick={(e) => { opener.current = e.currentTarget; setOpen(a); }}
          >
            <img src={api.attachmentUrl(a.id)} alt={a.name} loading="lazy" width={a.width} height={a.height} />
          </button>
        ))}
      </div>
      {open && <Lightbox image={open} t={t} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The large image in a modal dialog: Escape, the close button or a click beside the image close it. */
function Lightbox({ image, t, onClose }: { image: ChatAttachment; t: T; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const close = () => {
    ref.current?.close();
    onClose();
  };
  return (
    <dialog
      ref={ref} className="lightbox" aria-label={image.name} data-testid="lightbox"
      onClose={onClose} onCancel={(e) => { e.preventDefault(); close(); }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <img src={api.attachmentUrl(image.id)} alt={image.name} />
      <button type="button" className="btn tiny lightbox-close" onClick={close} autoFocus data-testid="lightbox-close">{t('imageClose')}</button>
    </dialog>
  );
}
