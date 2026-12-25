import { useEffect, useMemo, useRef } from 'react';
import { Mic2, RotateCcw, Sparkles } from 'lucide-react';
import type { Track } from '../../data/types';
import type { LyricStyle } from '../../lyrics/types';
import {
  findActiveLine,
  wordProgress,
  type LyricCue,
  type LyricsDoc,
} from '../../lyrics/lyricsService';
import { useAppStore } from '../../store/useAppStore';

export interface LyricsViewProps {
  track: Track;
  doc: LyricsDoc | null;
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  onSeek: (seconds: number) => void;
  style: LyricStyle;
  variant?: 'full' | 'compact';
}

const SKELETON_WIDTHS = ['62%', '84%', '48%', '74%', '56%', '80%', '42%'];

function WordLine({ line, progressMs, style }: { line: LyricCue; progressMs: number; style: LyricStyle }) {
  return (
    <>
      {line.words.map((word, wi) => {
        const p = wordProgress(word, progressMs);
        return (
          <span key={`${word.startMs}-${wi}`} className="ly-word" data-p={p >= 1 ? 'done' : p > 0 ? 'part' : 'todo'}>
            <span className="ly-word__base">{word.text}</span>
            <span
              className="ly-word__fill"
              aria-hidden="true"
              style={{ clipPath: `inset(0 ${Math.round((1 - p) * 100)}% 0 0)` }}
            >
              {word.text}
            </span>
            {style === 'holo' && p > 0 && p < 1 && (
              <span className="ly-word__spark" aria-hidden="true" style={{ left: `${Math.round(p * 100)}%` }} />
            )}
            {wi < line.words.length - 1 ? ' ' : ''}
          </span>
        );
      })}
    </>
  );
}

/**
 * Lyric renderer shared by the lyric screen, the full player's lyric pane and
 * any other surface. Supports five visual styles:
 *   karaoke — word-by-word fill sweep (estimated or real word timings)
 *   apple   — soft-focus active line that blooms and sharpens
 *   holo    — iridescent chrome fill with a travelling glass glint
 *   classic — editorial serif sheet with warm ink
 *   minimal — monospaced column with an accent tick
 */
export function LyricsView({ track, doc, loading, error, onRetry, onSeek, style, variant = 'full' }: LyricsViewProps) {
  const progress = useAppStore((s) => s.progress);
  const reducedMotion = useAppStore((s) => s.settings.reducedMotion);
  const listRef = useRef<HTMLDivElement>(null);
  const userScrollAt = useRef(0);
  const progressMs = Math.max(0, progress * 1000);

  const lines = doc?.lines ?? [];
  const activeIndex = useMemo(
    () => (doc?.status === 'synced' ? findActiveLine(lines, progressMs) : -1),
    [doc?.status, lines, progressMs],
  );

  const scrollToActive = (behavior: ScrollBehavior) => {
    const container = listRef.current;
    if (!container || activeIndex < 0 || doc?.status !== 'synced') return;
    if (Date.now() - userScrollAt.current < 2800) return;
    const el = container.querySelector<HTMLElement>('.lyr-line.is-active');
    if (!el) return;
    const target = el.offsetTop - container.clientHeight * (variant === 'full' ? 0.4 : 0.42) + el.offsetHeight / 2;
    const top = Math.max(0, Math.min(target, Math.max(0, container.scrollHeight - container.clientHeight)));
    container.scrollTo({ top, behavior: reducedMotion ? 'auto' : behavior });
  };

  // Keep the active line comfortably in view unless the reader is scrolling.
  useEffect(() => {
    scrollToActive(reducedMotion ? 'auto' : 'smooth');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, track.id, doc?.status, doc, variant, reducedMotion]);

  // The list box changes size when the style picker opens/closes or the
  // viewport resizes — re-centre the active line instantly in those cases.
  useEffect(() => {
    const container = listRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    let first = true;
    const ro = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      scrollToActive('auto');
    });
    ro.observe(container);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, doc?.status, variant, reducedMotion]);

  // New song: snap to a sensible start.
  useEffect(() => {
    const container = listRef.current;
    if (container) container.scrollTop = 0;
    userScrollAt.current = 0;
  }, [track.id]);

  const markUserScroll = () => {
    userScrollAt.current = Date.now();
  };

  const rootClass = `lyr-view lyr-view--${variant} lyr-style--${style}`;

  if (loading || (!doc && !error)) {
    return (
      <div className={`${rootClass} is-loading`} aria-busy="true" aria-label="Loading lyrics">
        <div className="lyr-skeleton" aria-hidden="true">
          {SKELETON_WIDTHS.map((w, i) => (
            <span key={i} className="lyr-skeleton__line" style={{ width: w, animationDelay: `${i * 90}ms` }} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className={`${rootClass} lyr-state`} role="status">
        <div className="lyr-state__icon" aria-hidden="true"><Mic2 size={24} strokeWidth={1.7} /></div>
        <h3 className="lyr-state__title">Lyrics couldn’t be loaded</h3>
        <p className="lyr-state__copy">{error}</p>
        {onRetry && (
          <button type="button" className="lyr-state__retry" onClick={onRetry}>
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" /> Try again
          </button>
        )}
      </div>
    );
  }

  if (!doc || doc.status === 'not_found') {
    return (
      <div className={`${rootClass} lyr-state`} role="status">
        <div className="lyr-state__icon" aria-hidden="true"><Mic2 size={24} strokeWidth={1.7} /></div>
        <h3 className="lyr-state__title">No lyrics for this track yet</h3>
        <p className="lyr-state__copy">
          {doc?.message ?? `We couldn’t find a match for “${track.title}” in the lyrics library.`}
        </p>
        {onRetry && (
          <button type="button" className="lyr-state__retry" onClick={onRetry}>
            <RotateCcw size={14} strokeWidth={2} aria-hidden="true" /> Check again
          </button>
        )}
      </div>
    );
  }

  if (doc.status === 'instrumental') {
    return (
      <div className={`${rootClass} lyr-state lyr-state--instrumental`} role="status">
        <div className="lyr-state__icon" aria-hidden="true"><Sparkles size={24} strokeWidth={1.7} /></div>
        <h3 className="lyr-state__title">Instrumental</h3>
        <p className="lyr-state__copy">This track has no words — let the music speak.</p>
      </div>
    );
  }

  if (doc.status === 'plain') {
    return (
      <div className={`${rootClass} is-plain`}>
        <div className="lyr-list lyr-list--plain" ref={listRef} aria-label={`Lyrics for ${track.title}`}>
          {doc.plain.map((line, i) =>
            line.trim() ? (
              <p key={i} className="lyr-plain-line">{line}</p>
            ) : (
              <span key={i} className="lyr-plain-gap" aria-hidden="true" />
            ),
          )}
        </div>
        <div className="lyr-footnote">Plain lyrics · not time-synced</div>
      </div>
    );
  }

  return (
    <div className={rootClass}>
      <div
        className="lyr-list"
        ref={listRef}
        role="list"
        aria-label={`Lyrics for ${track.title}`}
        onWheel={markUserScroll}
        onTouchMove={markUserScroll}
        onPointerDown={markUserScroll}
      >
        {lines.map((line, i) => {
          const isActive = i === activeIndex;
          const isPast = i < activeIndex;
          const useWords = isActive && line.words.length > 0 && (style === 'karaoke' || style === 'holo');
          return (
            <button
              key={`${line.startMs}-${i}`}
              type="button"
              role="listitem"
              className={`lyr-line ${isActive ? 'is-active' : ''} ${isPast ? 'is-past' : ''} ${i > activeIndex + 4 ? 'is-far' : ''}`}
              aria-current={isActive ? 'true' : undefined}
              onClick={() => onSeek(line.startMs / 1000)}
              title="Seek to this line"
            >
              <span className="lyr-line__index" aria-hidden="true" />
              <span className="lyr-line__text">
                {useWords ? (
                  <WordLine line={line} progressMs={progressMs} style={style} />
                ) : (
                  line.text
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
