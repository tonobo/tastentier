import { useState } from 'react';
import { formatVideoTime, parseVideoUrl, videoEmbedUrl, videoThumbnailUrl, videoWatchUrl, type ChatWidget } from '../../../shared/teacherChat';
import { useT } from '../../i18n';
import { widgetMsg } from './widgets.i18n';

type VideoData = Extract<ChatWidget, { type: 'video' }>;

const PROVIDER_NAME = { youtube: 'YouTube', vimeo: 'Vimeo' } as const;

/**
 * A video the teacher found: title, channel, "ab 1:23" and a preview image. A click opens the video in a new tab at
 * its start; nothing of YouTube or Vimeo is loaded into the page except the preview image – the player (YouTube's
 * no-cookie one) only on "Hier abspielen". The address is rebuilt from provider and id, and checked once more.
 */
export function VideoWidget({ widget }: { widget: VideoData }) {
  const t = useT(widgetMsg);
  const [playing, setPlaying] = useState(false);
  const href = videoWatchUrl(widget);
  // the server only stores checked ids; a widget that does not survive the same check is not shown as a link
  if (!parseVideoUrl(href)) return <p className="chat-widget widget-error muted small" data-testid="widget-error">{t('widgetError')}</p>;
  const thumb = videoThumbnailUrl(widget);
  const embed = videoEmbedUrl(widget);
  const host = widget.channel ? `${widget.channel} · ${PROVIDER_NAME[widget.provider]}` : PROVIDER_NAME[widget.provider];
  const from = widget.start ? t('videoFrom', { time: formatVideoTime(widget.start) }) : '';
  return (
    <figure className="chat-widget widget-video" data-testid="widget-video" data-provider={widget.provider}>
      {playing && embed ? (
        <div className="widget-video-frame">
          <iframe
            src={embed} title={widget.title} loading="lazy" referrerPolicy="strict-origin-when-cross-origin"
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" data-testid="widget-video-frame"
          />
        </div>
      ) : (
        <a className="widget-video-thumb" href={href} target="_blank" rel="noopener noreferrer" aria-label={t('videoOpenAria', { title: widget.title })} data-testid="widget-video-thumb">
          {thumb ? <img src={thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="widget-video-blank" aria-hidden="true" />}
          <span className="widget-video-play" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="28" height="28"><path d="M8 5v14l11-7z" fill="currentColor" /></svg>
          </span>
          {from && <span className="widget-video-start">{from}</span>}
        </a>
      )}
      <figcaption>
        <a className="widget-video-title" href={href} target="_blank" rel="noopener noreferrer" data-testid="widget-video-open">{widget.title}</a>
        <span className="muted small widget-video-host">{host}{from ? ` · ${from}` : ''}</span>
        {widget.note && <span className="widget-caption">{widget.note}</span>}
        {embed && !playing && (
          <button type="button" className="link-btn small" onClick={() => setPlaying(true)} data-testid="widget-video-play">{t('videoPlayHere')}</button>
        )}
      </figcaption>
    </figure>
  );
}
