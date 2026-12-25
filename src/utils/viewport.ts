import { useEffect, useState } from 'react';

export interface ViewportState {
  /** Width <= 760 (phone) or `pointer: coarse` (touch devices). */
  isMobile: boolean;
  /** Tablet portrait/landscape or small desktop windows. */
  isNarrow: boolean;
  /** 'portrait' | 'landscape' | 'unknown'. */
  orientation: 'portrait' | 'landscape' | 'unknown';
}

function detect(): ViewportState {
  if (typeof window === 'undefined') return { isMobile: false, isNarrow: false, orientation: 'unknown' };
  const width = window.innerWidth || 0;
  const isCoarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  let orientation: ViewportState['orientation'] = 'unknown';
  if (width > 0) {
    orientation = 'portrait';
    if (typeof window.matchMedia === 'function' && window.matchMedia('(orientation: landscape)').matches) orientation = 'landscape';
  }
  return { isMobile: width <= 760 || isCoarse, isNarrow: width > 0 && width <= 1024, orientation };
}

/** Shared responsive viewport detection (CSS media queries stay authoritative for styling). */
export function useViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>(detect);
  useEffect(() => {
    const update = () => setState(detect());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, []);
  return state;
}
