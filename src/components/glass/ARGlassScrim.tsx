import type { PointerEventHandler } from 'react';
import { useGlass } from '../../glass/useGlass';
import { useAppStore } from '../../store/useAppStore';

export interface ARGlassScrimProps {
  id: string;
  /** Engine draw layer — must sit above the content it dims and below the sheet it backs. */
  layer?: number;
  /** `modal` washes the studio white/graphite; `sheet` is a deeper cinematic dim. */
  variant?: 'modal' | 'sheet';
  className?: string;
  onPointerDown?: PointerEventHandler<HTMLDivElement>;
  onClick?: PointerEventHandler<HTMLDivElement>;
}

/**
 * ARGlassScrim — a WebGL-drawn foreground scrim registered with GlassEngine.
 * Because the DOM layer is transparent, the dim is painted in the canvas layer
 * order (above app glass, below the dialog/sheet glass) so the foreground pane
 * keeps its full optical fidelity.
 */
export function ARGlassScrim({
  id,
  layer = 90,
  variant = 'modal',
  className = '',
  onPointerDown,
  onClick,
}: ARGlassScrimProps) {
  const pref = useAppStore((s) => s.settings.theme);
  const sysDark =
    typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const isDark = pref === 'dark' || (pref === 'system' && sysDark);

  const fill: [number, number, number, number] =
    variant === 'sheet'
      ? isDark
        ? [0, 0, 0, 0.54]
        : [0.07, 0.06, 0.05, 0.34]
      : isDark
        ? [0.02, 0.025, 0.035, 0.58]
        : [0.965, 0.958, 0.94, 0.52];

  const { ref } = useGlass<HTMLDivElement>({
    kind: 'scrim',
    id,
    layer,
    interactive: false,
    mode: 'none',
    fill,
  });

  return (
    <div
      ref={ref}
      className={`scrim-el ${className}`}
      aria-hidden="true"
      onPointerDown={onPointerDown}
      onClick={onClick}
    />
  );
}
