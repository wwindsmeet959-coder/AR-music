import { forwardRef, useCallback, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode, type Ref } from 'react';
import { useGlass, type UseGlassOptions } from '../../glass/useGlass';
import type { GlassKind, GlassLook } from '../../glass/types';

export interface GlassCommonProps {
  kind?: GlassKind;
  radius?: number | [number, number, number, number];
  layer?: number;
  look?: GlassLook;
  interactive?: boolean;
  mode?: 'button' | 'card' | 'drag' | 'none';
  dragStrength?: number;
  active?: boolean;
  enabled?: boolean;
  seed?: number;
  activeGlow?: number;
  glassId?: string;
}

function glassOptionsFrom(p: GlassCommonProps, defaults: Partial<UseGlassOptions>): UseGlassOptions {
  return {
    kind: p.kind ?? defaults.kind ?? 'panel',
    radius: p.radius ?? defaults.radius ?? 28,
    layer: p.layer ?? defaults.layer,
    look: { ...(defaults.look ?? {}), ...(p.look ?? {}) },
    interactive: p.interactive ?? defaults.interactive ?? true,
    mode: p.mode ?? defaults.mode,
    dragStrength: p.dragStrength ?? defaults.dragStrength,
    active: p.active ?? false,
    enabled: p.enabled ?? true,
    seed: p.seed ?? defaults.seed,
    activeGlow: p.activeGlow ?? defaults.activeGlow,
    id: p.glassId,
  };
}

function useMergedRef<T>(inner: Ref<T | null>, outer?: Ref<T | null>) {
  return useCallback(
    (el: T | null) => {
      (inner as { current: T | null }).current = el;
      if (typeof outer === 'function') outer(el);
      else if (outer && typeof outer === 'object') (outer as { current: T | null }).current = el;
    },
    [inner, outer],
  );
}

// ---------------------------------------------------------------------------
// ARGlassPanel
// ---------------------------------------------------------------------------

export interface ARGlassPanelProps extends HTMLAttributes<HTMLDivElement>, GlassCommonProps {
  children?: ReactNode;
  as?: 'div' | 'section' | 'aside' | 'article' | 'header' | 'nav';
}

export const ARGlassPanel = forwardRef<HTMLDivElement, ARGlassPanelProps>(function ARGlassPanel(
  { children, className = '', kind, radius, layer, look, interactive, mode, dragStrength, active, enabled, seed, activeGlow, glassId, as: Tag = 'div', onPointerEnter, onPointerMove, onPointerDown, onPointerUp, onPointerCancel, onPointerLeave, onLostPointerCapture, ...rest },
  outerRef,
) {
  const glass = useGlass<HTMLDivElement>(
    glassOptionsFrom({ kind, radius, layer, look, interactive, mode, dragStrength, active, enabled, seed, activeGlow, glassId }, {
      kind: 'panel', radius: 30, interactive: true, mode: 'card', dragStrength: 0.1,
    }),
  );
  const setRef = useMergedRef(glass.ref, outerRef);
  const h = glass.handlers;
  return (
    <Tag
      {...rest}
      ref={setRef as never}
      className={`ar-glass ar-glass--${kind ?? 'panel'} ${className}`}
      onPointerEnter={(e) => { h.onPointerEnter(e); onPointerEnter?.(e); }}
      onPointerMove={(e) => { h.onPointerMove(e); onPointerMove?.(e); }}
      onPointerDown={(e) => { onPointerDown?.(e); h.onPointerDown(e); }}
      onPointerUp={(e) => { h.onPointerUp(e); onPointerUp?.(e); }}
      onPointerCancel={(e) => { h.onPointerCancel(e); onPointerCancel?.(e); }}
      onPointerLeave={(e) => { h.onPointerLeave(e); onPointerLeave?.(e); }}
      onLostPointerCapture={(e) => { h.onLostPointerCapture(e); onLostPointerCapture?.(e); }}
    >
      {children}
    </Tag>
  );
});

// ---------------------------------------------------------------------------
// ARGlassCard
// ---------------------------------------------------------------------------

export interface ARGlassCardProps extends HTMLAttributes<HTMLDivElement>, GlassCommonProps {
  children?: ReactNode;
  padded?: boolean;
}

export const ARGlassCard = forwardRef<HTMLDivElement, ARGlassCardProps>(function ARGlassCard(
  { children, className = '', padded = false, kind, radius, layer, look, interactive, mode, dragStrength, active, enabled, seed, activeGlow, glassId, onPointerEnter, onPointerMove, onPointerDown, onPointerUp, onPointerCancel, onPointerLeave, onLostPointerCapture, ...rest },
  outerRef,
) {
  const glass = useGlass<HTMLDivElement>(
    glassOptionsFrom({ kind: kind ?? 'card', radius, layer, look, interactive, mode, dragStrength, active, enabled, seed, activeGlow, glassId }, {
      kind: 'card', radius: 26, interactive: true, mode: 'card', dragStrength: 0.17, layer: 12,
    }),
  );
  const setRef = useMergedRef(glass.ref, outerRef);
  const h = glass.handlers;
  return (
    <div
      {...rest}
      ref={setRef}
      className={`ar-glass ar-glass--card ${padded ? 'is-padded' : ''} ${className}`}
      onPointerEnter={(e) => { h.onPointerEnter(e); onPointerEnter?.(e); }}
      onPointerMove={(e) => { h.onPointerMove(e); onPointerMove?.(e); }}
      onPointerDown={(e) => { onPointerDown?.(e); h.onPointerDown(e); }}
      onPointerUp={(e) => { h.onPointerUp(e); onPointerUp?.(e); }}
      onPointerCancel={(e) => { h.onPointerCancel(e); onPointerCancel?.(e); }}
      onPointerLeave={(e) => { h.onPointerLeave(e); onPointerLeave?.(e); }}
      onLostPointerCapture={(e) => { h.onLostPointerCapture(e); onLostPointerCapture?.(e); }}
    >
      {children}
    </div>
  );
});

// ---------------------------------------------------------------------------
// ARGlassButton
// ---------------------------------------------------------------------------

export interface ARGlassButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, GlassCommonProps {
  children?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  tone?: 'default' | 'primary' | 'ghost';
}

export const ARGlassButton = forwardRef<HTMLButtonElement, ARGlassButtonProps>(function ARGlassButton(
  { children, className = '', size = 'md', tone = 'default', kind, radius, layer, look, interactive, mode, dragStrength, active, enabled, seed, activeGlow, glassId, disabled, type = 'button', onPointerEnter, onPointerMove, onPointerDown, onPointerUp, onPointerCancel, onPointerLeave, onLostPointerCapture, ...rest },
  outerRef,
) {
  const glass = useGlass<HTMLButtonElement>(
    glassOptionsFrom(
      {
        kind: kind ?? 'button',
        radius: radius ?? 999,
        layer: layer ?? 34,
        look: { shadow: 0.9, frost: tone === 'primary' ? 0.55 : 1, smoke: tone === 'primary' ? 0.62 : 0.02, tint: tone === 'primary' ? 0.02 : 0.04, bloom: tone === 'primary' ? 0.55 : 0.35, ...(look ?? {}) },
        interactive,
        mode,
        dragStrength,
        active,
        enabled,
        seed,
        activeGlow,
        glassId,
      },
      { kind: 'button', radius: 999, interactive: true, mode: 'button', dragStrength: 0.22, layer: 34 },
    ),
  );
  const setRef = useMergedRef(glass.ref, outerRef);
  const h = glass.handlers;
  return (
    <button
      {...rest}
      ref={setRef}
      type={type}
      disabled={disabled}
      className={`ar-glass-btn ar-glass-btn--${size} ar-glass-btn--${tone} ${active ? 'is-active' : ''} ${className}`}
      onPointerEnter={(e) => { h.onPointerEnter(e); onPointerEnter?.(e); }}
      onPointerMove={(e) => { h.onPointerMove(e); onPointerMove?.(e); }}
      onPointerDown={(e) => { onPointerDown?.(e); h.onPointerDown(e); }}
      onPointerUp={(e) => { h.onPointerUp(e); onPointerUp?.(e); }}
      onPointerCancel={(e) => { h.onPointerCancel(e); onPointerCancel?.(e); }}
      onPointerLeave={(e) => { h.onPointerLeave(e); onPointerLeave?.(e); }}
      onLostPointerCapture={(e) => { h.onLostPointerCapture(e); onLostPointerCapture?.(e); }}
    >
      {children}
    </button>
  );
});

// ---------------------------------------------------------------------------
// ARGlassIconButton — circular glass button
// ---------------------------------------------------------------------------

export interface ARGlassIconButtonProps extends Omit<ARGlassButtonProps, 'children' | 'size'> {
  children: ReactNode;
  label: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'default' | 'primary' | 'ghost';
}

export const ARGlassIconButton = forwardRef<HTMLButtonElement, ARGlassIconButtonProps>(function ARGlassIconButton(
  { children, label, className = '', size = 'md', tone = 'default', active, ...rest },
  ref,
) {
  return (
    <ARGlassButton
      ref={ref}
      aria-label={label}
      title={label}
      active={active}
      tone={tone}
      className={`ar-icon-btn ar-icon-btn--${size} ${className}`}
      {...rest}
    >
      {children}
    </ARGlassButton>
  );
});
