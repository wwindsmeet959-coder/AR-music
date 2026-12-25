import { useEffect, useRef, type RefObject } from 'react';
import { glassEngine } from '../../glass/engine';
import { TravelSpring, clamp } from '../../glass/physics';
import { useGlass } from '../../glass/useGlass';
import { useAppStore } from '../../store/useAppStore';
import type { NavKey } from '../../data/types';

export interface UseNavIndicatorOptions {
  active: NavKey;
  containerRef: RefObject<HTMLElement | null>;
  radius?: number;
  layer?: number;
  enabled?: boolean;
  dragStrength?: number;
}

/**
 * Drives a dynamic glass node so it glides between navigation items on a
 * spring. Velocity is fed back into the glass deformation ("manual pull"), so
 * the selected pill stretches in the direction of travel and settles with a
 * soft liquid wobble instead of a linear CSS transform.
 */
export function useNavIndicator({ active, containerRef, radius = 18, layer = 22, enabled = true }: UseNavIndicatorOptions) {
  const activeRef = useRef(active);
  activeRef.current = active;

  const glass = useGlass<HTMLDivElement>({
    kind: 'indicator',
    radius,
    layer,
    interactive: false,
    mode: 'none',
    dynamic: true,
    active: true,
    activeGlow: 0.62,
    look: { frost: 0.62, reflection: 1.32, thickness: 1.0, shadow: 0.34, tint: 0.012, refraction: 1.08, bloom: 0.4 },
  });

  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    let last = 0;
    let hasRect = false;
    const travel = new TravelSpring();
    const proxy = glass.ref.current;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const node = glass.nodeRef.current;
      const container = containerRef.current;
      if (!node || !container) return;
      const dt = last ? Math.min(0.04, (now - last) / 1000) : 1 / 60;
      last = now;
      const item = container.querySelector<HTMLElement>(`[data-nav="${activeRef.current}"]`);
      const r = item?.getBoundingClientRect();
      if (!r || r.width < 2 || r.height < 2) {
        node.visible = false;
        hasRect = false;
        return;
      }
      const target = { x: r.left, y: r.top, w: r.width, h: r.height };
      const reduced = useAppStore.getState().settings.reducedMotion;
      const changed =
        !hasRect ||
        Math.abs(travel.x.target - target.x) > 0.3 ||
        Math.abs(travel.y.target - target.y) > 0.3 ||
        Math.abs(travel.w.target - target.w) > 0.3 ||
        Math.abs(travel.h.target - target.h) > 0.3;

      if (!hasRect || reduced) {
        travel.snap(target);
        hasRect = true;
      } else if (changed) {
        travel.setTarget(target);
      }

      if (!reduced) travel.step(dt);

      const rect = {
        x: travel.x.value,
        y: travel.y.value,
        w: Math.max(8, travel.w.value),
        h: Math.max(8, travel.h.value),
      };
      glassEngine.setRect(glass.id, rect);

      if (node) {
        const v = travel.velocity;
        const pullX = clamp(v.x * 0.0058, -15, 15);
        const pullY = clamp(v.y * 0.0042, -8, 8);
        node.manualPull.x = pullX;
        node.manualPull.y = pullY;
      }
    };
    raf = requestAnimationFrame(tick);
    void proxy;
    return () => cancelAnimationFrame(raf);
  }, [enabled, containerRef, glass.id, glass.nodeRef, glass.ref]);

  return glass;
}
