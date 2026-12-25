import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { glassEngine } from '../../glass/engine';
import { useGlass } from '../../glass/useGlass';

export interface ARGlassSliderProps {
  /** Normalised value 0..1 */
  value: number;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  ariaLabel: string;
  size?: 'sm' | 'md' | 'lg';
  disabled?: boolean;
  className?: string;
  /** Optional formatted readout shown by assistive tech */
  valueText?: string;
  glassId?: string;
  step?: number;
  /** Layer ordering for the glass track (thumb sits just above it). */
  layer?: number;
}

const THUMB: Record<'sm' | 'md' | 'lg', number> = { sm: 18, md: 22, lg: 26 };

/**
 * ARGlassSlider — transparent refractive glass track with a separate glass
 * lens thumb. The track itself is a live glass node, so dragging stretches the
 * track toward the finger while the thumb specular ignites.
 */
export function ARGlassSlider({
  value,
  onChange,
  onCommit,
  ariaLabel,
  size = 'md',
  disabled = false,
  className = '',
  valueText,
  glassId,
  step = 0.025,
  layer = 24,
}: ARGlassSliderProps) {
  const [dragValue, setDragValue] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [focused, setFocused] = useState(false);
  const draggingRef = useRef(false);
  const pendingRef = useRef(value);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const thumbSize = THUMB[size];
  const inset = thumbSize / 2;

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
  const display = clamp01(dragValue ?? value);

  const track = useGlass<HTMLDivElement>({
    kind: 'track',
    radius: 999,
    layer,
    interactive: !disabled,
    mode: disabled ? 'none' : 'drag',
    dragStrength: 0.1,
    active: dragging || focused,
    activeGlow: 0.55,
    look: { frost: 1.12, shadow: 0.46, thickness: 0.92, tint: 0.03 },
    id: glassId,
  });

  const thumb = useGlass<HTMLDivElement>({
    kind: 'thumb',
    radius: 999,
    layer: layer + 21,
    interactive: false,
    mode: 'none',
    active: dragging || focused,
    activeGlow: 0.95,
    look: { shadow: 0.9, frost: 0.42, reflection: 1.2, refraction: 1.25 },
    seed: (Math.abs(Number(glassId?.length ?? 3)) % 7) / 7,
  });

  // Keep the WebGL thumb aligned with the DOM thumb after React moves it.
  useLayoutEffect(() => {
    glassEngine.markDirty();
  }, [display, size]);

  const combineRefs = useCallback(
    (el: HTMLDivElement | null) => {
      (track.ref as { current: HTMLDivElement | null }).current = el;
      rootRef.current = el;
    },
    [track.ref],
  );

  const valueFromClientX = useCallback(
    (clientX: number) => {
      const el = rootRef.current;
      if (!el) return pendingRef.current;
      const rect = el.getBoundingClientRect();
      const usable = Math.max(1, rect.width - thumbSize);
      return clamp01((clientX - rect.left - inset) / usable);
    },
    [inset, thumbSize],
  );

  const applyFromEvent = useCallback(
    (clientX: number) => {
      const v = valueFromClientX(clientX);
      pendingRef.current = v;
      setDragValue(v);
      onChange(v);
    },
    [onChange, valueFromClientX],
  );

  const finishDrag = useCallback(() => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setDragging(false);
    const v = pendingRef.current;
    setDragValue(null);
    onCommit?.(v);
  }, [onCommit]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    draggingRef.current = true;
    setDragging(true);
    pendingRef.current = value;
    applyFromEvent(e.clientX);
    track.handlers.onPointerDown(e);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    track.handlers.onPointerMove(e);
    if (draggingRef.current) applyFromEvent(e.clientX);
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    track.handlers.onPointerUp(e);
    finishDrag();
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };

  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    track.handlers.onPointerCancel(e);
    if (draggingRef.current) {
      draggingRef.current = false;
      setDragging(false);
      setDragValue(null);
      onChange(value);
      pendingRef.current = value;
    }
  };

  const onLostPointerCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    track.handlers.onLostPointerCapture(e);
    finishDrag();
  };

  const nudge = (delta: number) => {
    if (disabled) return;
    const next = clamp01(value + delta);
    onChange(next);
    onCommit?.(next);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const big = e.shiftKey ? 0.1 : step;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        e.preventDefault();
        nudge(big);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        e.preventDefault();
        nudge(-big);
        break;
      case 'PageUp':
        e.preventDefault();
        nudge(0.1);
        break;
      case 'PageDown':
        e.preventDefault();
        nudge(-0.1);
        break;
      case 'Home':
        e.preventDefault();
        onChange(0);
        onCommit?.(0);
        break;
      case 'End':
        e.preventDefault();
        onChange(1);
        onCommit?.(1);
        break;
      default:
        break;
    }
  };

  const pct = display * 100;
  const fillWidth = `calc(${inset - 6}px + (100% - ${inset * 2}px) * ${display})`;
  const thumbLeft = `calc(${inset}px + (100% - ${inset * 2}px) * ${display})`;

  return (
    <div
      ref={combineRefs}
      className={`ar-slider ar-slider--${size} ${dragging ? 'is-dragging' : ''} ${disabled ? 'is-disabled' : ''} ${className}`}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct)}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      onPointerEnter={track.handlers.onPointerEnter}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={track.handlers.onPointerLeave}
      onLostPointerCapture={onLostPointerCapture}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={onKeyDown}
    >
      <div className="ar-slider__rail" aria-hidden="true" />
      <div className="ar-slider__fill" style={{ width: fillWidth }} aria-hidden="true" />
      <div
        ref={thumb.ref}
        className="ar-slider__thumb"
        style={{ left: thumbLeft, width: thumbSize, height: thumbSize }}
        aria-hidden="true"
      />
    </div>
  );
}
