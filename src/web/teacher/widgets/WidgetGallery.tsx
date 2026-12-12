// Reference page of the teacher's chat widgets (/teacher-widgets): not linked in the navigation; used by the E2E tests
// and for screenshots. `?change=<id>` adds the card of a real change of the signed-in learner (with a working undo).

import { useSearchParams } from 'react-router-dom';
import type { ChatWidget } from '../../../shared/teacherChat';
import { useLang, useT } from '../../i18n';
import { ChatWidgetView } from './index';
import { widgetMsg } from './widgets.i18n';

const SAMPLES: Record<'de' | 'en', ChatWidget[]> = {
  de: [
    { type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: 'C-Lage: Daumen auf c¹, jeder Finger eine Taste.' },
    { type: 'keyboard', notes: [48, 50, 52, 53, 55], fingers: [5, 4, 3, 2, 1], hand: 'left', caption: 'C-Lage links: kleiner Finger auf c.' },
    { type: 'score_excerpt', scoreId: 'u4-haenschen', fromBar: 7, toBar: 8, hand: 'left', caption: 'Hier wechselt die linke Hand.' },
    { type: 'practice', target: { kind: 'piece', scoreId: 'u4-haenschen' }, hand: 'left', fromBar: 7, toBar: 8, tempoPercent: 60, mode: 'play', label: 'Takt 7–8 links üben' },
    { type: 'practice', target: { kind: 'trainer', trainer: 'reading' }, label: 'Notenlesen' },
    { type: 'video', provider: 'vimeo', videoId: '76979871', title: 'Daumenuntersatz langsam erklärt', channel: 'Beispielkanal', start: 83, note: 'Achte ab 1:23 auf den Daumen.' },
    { type: 'change', summary: 'Fokus bis 14. Dezember: „Hänschen klein (1. Teil)“, Takt 7–8, linke Hand', changeId: null },
  ],
  en: [
    { type: 'keyboard', notes: [60, 62, 64, 65, 67], fingers: [1, 2, 3, 4, 5], hand: 'right', caption: 'C position: thumb on middle C, one finger per key.' },
    { type: 'keyboard', notes: [48, 50, 52, 53, 55], fingers: [5, 4, 3, 2, 1], hand: 'left', caption: 'C position, left hand: little finger on C3.' },
    { type: 'score_excerpt', scoreId: 'u4-haenschen', fromBar: 7, toBar: 8, hand: 'left', caption: 'This is where the left hand moves.' },
    { type: 'practice', target: { kind: 'piece', scoreId: 'u4-haenschen' }, hand: 'left', fromBar: 7, toBar: 8, tempoPercent: 60, mode: 'play', label: 'Practise bars 7–8, left hand' },
    { type: 'practice', target: { kind: 'trainer', trainer: 'reading' }, label: 'Note reading' },
    { type: 'video', provider: 'vimeo', videoId: '76979871', title: 'Thumb under, explained slowly', channel: 'Example channel', start: 83, note: 'From 1:23, watch the thumb.' },
    { type: 'change', summary: 'Focus until 14 December: “Hänschen klein (part 1)”, bars 7–8, left hand', changeId: null },
  ],
};

export function WidgetGalleryPage() {
  const t = useT(widgetMsg);
  const lang = useLang();
  const [params] = useSearchParams();
  const change = params.get('change');
  const widgets: ChatWidget[] = [...SAMPLES[lang]];
  if (change && /^\d+$/.test(change)) widgets.push({ type: 'change', summary: params.get('summary') ?? `#${change}`, changeId: change });
  return (
    <div className="page narrow" data-testid="widget-gallery">
      <h1>{t('galleryTitle')}</h1>
      <p className="muted">{t('galleryIntro')}</p>
      {widgets.map((w, i) => (
        <section key={i} className="card" data-testid={`gallery-${w.type}`}>
          <ChatWidgetView widget={w} />
        </section>
      ))}
    </div>
  );
}
