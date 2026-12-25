import { flushSync } from 'react-dom';

type ViewTransitionDoc = Document & {
  startViewTransition?: (callback: () => void) => { finished: Promise<void> };
};

/**
 * Runs a state update inside the browser View Transitions API when available
 * (and when the user has not requested reduced motion). The mini-player art and
 * the full-screen player art share the `player-art` transition name so the
 * cover morphs continuously between the two surfaces. Otherwise the update
 * runs synchronously and CSS enter animations take over.
 */
export function withPlayerTransition(update: () => void) {
  const doc = document as ViewTransitionDoc;
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduced) {
    update();
    return;
  }
  try {
    doc.startViewTransition(() => {
      flushSync(update);
    });
  } catch {
    update();
  }
}
