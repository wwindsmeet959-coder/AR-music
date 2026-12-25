import { useEffect, useId, useMemo, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { glassEngine, type GlassNode } from './engine';
import type { GlassNodeOptions } from './types';

export interface UseGlassOptions extends Omit<GlassNodeOptions, 'id' | 'el'> {
  id?: string;
  /** Mark the element as the active/selected glass object (springs its rim glow). */
  active?: boolean;
}

export interface GlassHandlers {
  onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (e: ReactPointerEvent<HTMLElement>) => void;
  onLostPointerCapture: (e: ReactPointerEvent<HTMLElement>) => void;
}

export interface UseGlassResult<T extends HTMLElement> {
  ref: RefObject<T | null>;
  handlers: GlassHandlers;
  id: string;
  nodeRef: RefObject<GlassNode | null>;
}

/**
 * Connects any DOM element to the shared WebGL optical engine. The element is
 * only a transparent hit-target/layout box — its glass body, shadow, refraction,
 * edge light and liquid deformation are all rendered by GlassEngine.
 */
export function useGlass<T extends HTMLElement = HTMLDivElement>(
  options: UseGlassOptions = { kind: 'panel' },
): UseGlassResult<T> {
  const autoId = useId();
  const id = options.id ?? `glass-${autoId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const ref = useRef<T | null>(null);
  const nodeRef = useRef<GlassNode | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const {
    kind,
    radius,
    layer,
    look,
    interactive = true,
    mode,
    dragStrength,
    enabled = true,
    seed,
    dynamic,
    fill,
    activeGlow,
    active,
  } = options;

  // Register once per id
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = optionsRef.current;
    el.classList.add('glass-el');
    el.dataset.glassKind = o.kind;
    const node = glassEngine.register({
      id,
      el,
      kind: o.kind,
      radius: o.radius,
      layer: o.layer,
      look: o.look,
      interactive: o.interactive ?? true,
      mode: o.mode,
      dragStrength: o.dragStrength,
      enabled: o.enabled ?? true,
      seed: o.seed,
      dynamic: o.dynamic,
      fill: o.fill,
      activeGlow: o.activeGlow,
    });
    nodeRef.current = node;
    glassEngine.setActive(id, !!o.active);

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => glassEngine.markDirty()) : null;
    if (ro) ro.observe(el);
    const onWinResize = () => glassEngine.markDirty();
    window.addEventListener('resize', onWinResize, { passive: true });

    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', onWinResize);
      glassEngine.unregister(id);
      nodeRef.current = null;
    };
  }, [id]);

  // Targeted, low-frequency property syncing
  const lookKey = JSON.stringify(look ?? {});
  useEffect(() => {
    const node = nodeRef.current;
    if (!node) return;
    glassEngine.setLook(id, look ?? {});
    node.kind = kind;
    node.radius = radius ?? 24;
    node.layer = layer ?? node.layer;
    node.dynamic = dynamic ?? false;
    node.fill = fill;
    node.interactive = interactive;
    node.mode = mode ?? node.mode;
    if (dragStrength !== undefined) node.dragStrength = dragStrength;
    if (seed !== undefined) node.seed = seed;
    if (activeGlow !== undefined) node.activeGlow = activeGlow;
    glassEngine.markDirty();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, lookKey, kind, radius, layer, dynamic, interactive, mode, dragStrength, seed, activeGlow, fill]);

  useEffect(() => {
    glassEngine.setEnabled(id, enabled);
  }, [id, enabled]);

  useEffect(() => {
    glassEngine.setActive(id, !!active);
  }, [id, active]);

  const handlers = useMemo<GlassHandlers>(() => {
    const get = () => nodeRef.current;
    return {
      onPointerEnter: (e) => {
        const n = get();
        if (n) glassEngine.nodePointerEnter(n, e.clientX, e.clientY);
      },
      onPointerMove: (e) => {
        const n = get();
        if (n) glassEngine.nodePointerMove(n, e.clientX, e.clientY, e.pointerType);
      },
      onPointerDown: (e) => {
        const n = get();
        if (!n) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        glassEngine.nodePointerDown(n, e.clientX, e.clientY);
        if (n.mode === 'drag') {
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
      },
      onPointerUp: (e) => {
        const n = get();
        if (!n) return;
        glassEngine.nodePointerUp(n);
        if (e.pointerType === 'touch') glassEngine.nodePointerLeave(n);
        if (n.mode === 'drag' && e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
      },
      onPointerCancel: (e) => {
        const n = get();
        if (!n) return;
        glassEngine.nodePointerUp(n);
        glassEngine.nodePointerLeave(n);
        if (n.mode === 'drag' && e.currentTarget.hasPointerCapture?.(e.pointerId)) {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }
      },
      onPointerLeave: (e) => {
        const n = get();
        if (!n) return;
        if (n.mode === 'drag' && e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
        glassEngine.nodePointerLeave(n);
      },
      onLostPointerCapture: (e) => {
        const n = get();
        if (!n) return;
        if (n.state.dragging) {
          glassEngine.nodePointerUp(n);
          if (e.pointerType === 'touch') glassEngine.nodePointerLeave(n);
        }
      },
    };
  }, []);

  return { ref, handlers, id, nodeRef };
}
