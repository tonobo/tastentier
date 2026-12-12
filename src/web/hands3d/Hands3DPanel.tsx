// The panel of the 3D hands on the practice page: a collapsible stage above the on-screen keyboard. The 3D module
// (three.js, the scene, the frame loop) is loaded only when the panel is open, so the page's first bundle stays as
// it was. Without WebGL the panel is not shown at all and the page draws the 2D hands as before.

import { lazy, Suspense, useEffect, useState } from 'react';
import { handsMsg } from '../components/Hands.i18n';
import { useT } from '../i18n';
import type { Hands3DProps } from './Hands3D';
import './hands3d.css';

const Hands3D = lazy(() => import('./Hands3D'));

let webgl: boolean | null = null;
/** Can this browser draw the 3D hands? (asked once; the probe context is given back at once) */
export function webglAvailable(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    webgl = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch {
    webgl = false;
  }
  return webgl;
}

const CLOSED_KEY = 'tastentier.ueben.haende3d-zu';

/** The learner's choice to fold the panel away (kept on this device). */
export function useHands3dOpen(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => {
    try {
      return window.localStorage.getItem(CLOSED_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const set = (next: boolean) => {
    setOpen(next);
    try {
      if (next) window.localStorage.removeItem(CLOSED_KEY);
      else window.localStorage.setItem(CLOSED_KEY, '1');
    } catch {
      /* private mode: not remembered */
    }
  };
  return [open, set];
}

export function Hands3DPanel({ open, onOpen, ...props }: Hands3DProps & { open: boolean; onOpen: (open: boolean) => void }) {
  const t = useT(handsMsg);
  // the first frame is drawn a moment after the module has arrived: the stage keeps its height meanwhile
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!open) setLoaded(false);
  }, [open]);
  return (
    <section className={`hands3d${open ? ' open' : ''}`} data-testid="hands3d" data-open={String(open)} data-loaded={String(loaded)} aria-label={t('view3d')} {...(open ? { 'data-launcher-avoid': '' } : {})}>
      <button type="button" className="hands3d-fold" onClick={() => onOpen(!open)} aria-expanded={open} title={t(open ? 'view3dHide' : 'view3dShow')} data-testid="hands3d-fold">
        <span className="chev" aria-hidden="true">{open ? '▾' : '▸'}</span>
        <span className="label">{t('view3d')}</span>
      </button>
      {open && (
        <Suspense fallback={<div className="hands3d-stage loading" data-testid="hands3d-loading" />}>
          <Loaded onLoaded={() => setLoaded(true)} />
          <Hands3D {...props} />
        </Suspense>
      )}
    </section>
  );
}

function Loaded({ onLoaded }: { onLoaded: () => void }) {
  useEffect(onLoaded, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
